import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { createWorkshopRequestHandler } from "../server/index.mjs";
import { createWorkshopStore } from "../server/workshopStore.mjs";

const sampleLevel = JSON.parse(
  await fs.readFile(new URL("../src/content/workshop/west-coast-1.json", import.meta.url), "utf8"),
);

function cloneSampleVariant(deltaRate = 0.25) {
  const copy = structuredClone(sampleLevel);
  copy.demandWindows[0].baseRate = Number((copy.demandWindows[0].baseRate + deltaRate).toFixed(2));
  return copy;
}

async function createTestContext() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "xiaolan-workshop-"));
  const distDir = path.join(tempDir, "dist");
  const dataDir = path.join(tempDir, "data");
  await fs.mkdir(path.join(distDir, "assets"), { recursive: true });
  await fs.writeFile(path.join(distDir, "index.html"), "<!doctype html><title>Xiaolan</title>", "utf8");
  await fs.writeFile(path.join(distDir, "assets", "app.js"), "console.log('ok');", "utf8");

  const adminToken = "test-admin-secret-2026";
  const handler = createWorkshopRequestHandler({
    distDir,
    dataDir,
    rateLimitMax: 0,
    adminToken,
  });

  async function request(method, url, body, extraHeaders = {}) {
    const req = new PassThrough();
    req.method = method;
    req.url = url;
    const reqHeaders = body !== undefined ? { "content-type": "application/json" } : {};
    for (const [k, v] of Object.entries(extraHeaders)) {
      reqHeaders[k.toLowerCase()] = v;
    }
    req.headers = reqHeaders;
    req.socket = { remoteAddress: "127.0.0.1" };
    if (body !== undefined) {
      req.end(typeof body === "string" ? body : JSON.stringify(body));
    } else {
      req.end();
    }

    const res = new PassThrough();
    const chunks = [];
    let statusCode = 200;
    const headers = {};
    res.writeHead = (status, hdrs = {}) => {
      statusCode = status;
      for (const [k, v] of Object.entries(hdrs)) {
        headers[k.toLowerCase()] = String(v);
      }
      return res;
    };
    res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    const finished = new Promise((resolve) => res.on("finish", resolve));

    await handler(req, res);
    await finished;

    const text = Buffer.concat(chunks).toString("utf8");
    return {
      status: statusCode,
      headers,
      text,
      json() {
        return JSON.parse(text);
      },
    };
  }

  return {
    request,
    dataDir,
    adminToken,
    async cleanup() {
      await fs.rm(tempDir, { recursive: true, force: true });
    },
  };
}

test("workshop server handles creator claiming, anti-impersonation, recovery, BFS check, CRUD, and admin ops", async () => {
  const ctx = await createTestContext();
  try {
    const healthRes = await ctx.request("GET", "/api/health");
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json().ok, true);

    // Reject reserved nicknames.
    const reservedRes = await ctx.request("POST", "/api/workshop/maps", {
      name: "冒充图",
      author: "小蓝官方",
      passcode: "123456",
      level: sampleLevel,
    });
    assert.equal(reservedRes.status, 400);

    // Reject disconnected road network (BFS check).
    const disconnectedLevel = structuredClone(sampleLevel);
    const isolatedId = disconnectedLevel.stations[0].id;
    disconnectedLevel.edges = disconnectedLevel.edges.filter(
      (edge) => edge.from !== isolatedId && edge.to !== isolatedId,
    );
    const disconnectedRes = await ctx.request("POST", "/api/workshop/maps", {
      name: "断路图",
      author: "黄导",
      passcode: "pass1234",
      level: disconnectedLevel,
    });
    assert.equal(disconnectedRes.status, 400);
    assert.match(disconnectedRes.json().error, /路网未连通/);

    // First upload claims nickname "黄导" with passcode.
    const uploadRes = await ctx.request("POST", "/api/workshop/maps", {
      name: "南区早高峰测试",
      author: "黄导",
      passcode: "pass1234",
      description: "玩家自制测试地图",
      level: sampleLevel,
    });
    assert.equal(uploadRes.status, 201);
    const uploadBody = uploadRes.json();
    const created = uploadBody.map;
    assert.match(created.id, /^community-/);
    assert.equal(created.creator.name, "黄导");
    assert.ok(uploadBody.sessionToken);

    // Duplicate content fingerprint blocked with 409.
    const dupRes = await ctx.request(
      "POST",
      "/api/workshop/maps",
      { name: "重复图", author: "黄导", level: sampleLevel },
      { "X-Creator-Token": uploadBody.sessionToken },
    );
    assert.equal(dupRes.status, 409);

    // Another user cannot impersonate "黄导" with wrong passcode -> 401; after 5 fails -> 429 cooldown.
    for (let i = 0; i < 5; i++) {
      const wrongRes = await ctx.request("POST", "/api/workshop/maps", {
        name: "李鬼图",
        author: "黄导",
        passcode: "wrong999",
        level: cloneSampleVariant(0.5 + i * 0.1),
      });
      assert.equal(wrongRes.status, 401);
    }
    const cooldownRes = await ctx.request("POST", "/api/workshop/auth", {
      author: "黄导",
      passcode: "pass1234",
    });
    assert.equal(cooldownRes.status, 429);

    // Another creator claims their own nickname and cannot edit/delete 黄导's map -> 403.
    const otherRes = await ctx.request("POST", "/api/workshop/maps", {
      name: "另一位创作者地图",
      author: "路人甲",
      passcode: "abcd1234",
      level: cloneSampleVariant(1.2),
    });
    assert.equal(otherRes.status, 201);
    const otherBody = otherRes.json();

    const forbiddenUpdate = await ctx.request(
      "PUT",
      `/api/workshop/maps/${created.id}`,
      { name: "篡改图名", level: cloneSampleVariant(1.5) },
      { "X-Creator-Token": otherBody.sessionToken },
    );
    assert.equal(forbiddenUpdate.status, 403);

    const forbiddenDelete = await ctx.request(
      "DELETE",
      `/api/workshop/maps/${created.id}`,
      {},
      { "X-Creator-Token": otherBody.sessionToken },
    );
    assert.equal(forbiddenDelete.status, 403);

    // Increment download then owner updates map -> downloads preserved, updatedAt added.
    const downloadRes = await ctx.request("POST", `/api/workshop/maps/${created.id}/download`);
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.json().downloads, 1);

    const updateRes = await ctx.request(
      "PUT",
      `/api/workshop/maps/${created.id}`,
      {
        name: "南区早高峰 v2",
        description: "已优化高峰客流",
        level: cloneSampleVariant(0.8),
      },
      { "X-Creator-Token": uploadBody.sessionToken },
    );
    assert.equal(updateRes.status, 200);
    const updatedMap = updateRes.json().map;
    assert.equal(updatedMap.level.name, "南区早高峰 v2");
    assert.equal(updatedMap.downloads, 1);
    assert.ok(updatedMap.updatedAt);

    // Cross-device auth recovery for "路人甲" succeeds and issues a new token.
    const authRes = await ctx.request("POST", "/api/workshop/auth", {
      author: "路人甲",
      passcode: "abcd1234",
    });
    assert.equal(authRes.status, 200);
    assert.equal(authRes.json().mapCount, 1);
    assert.ok(authRes.json().sessionToken);

    // Owner withdraws their map via DELETE.
    const delRes = await ctx.request(
      "DELETE",
      `/api/workshop/maps/${otherBody.map.id}`,
      {},
      { "X-Creator-Token": authRes.json().sessionToken },
    );
    assert.equal(delRes.status, 200);

    // Admin can delete any remaining map and reset a claimed nickname.
    const adminDelRes = await ctx.request(
      "DELETE",
      `/api/workshop/maps/${created.id}`,
      {},
      { "X-Admin-Token": ctx.adminToken },
    );
    assert.equal(adminDelRes.status, 200);

    const adminResetRes = await ctx.request(
      "DELETE",
      `/api/workshop/admin/creators/${encodeURIComponent("黄导")}`,
      undefined,
      { "X-Admin-Token": ctx.adminToken },
    );
    assert.equal(adminResetRes.status, 200);

    // Re-open store from disk: maps list is now empty, and _creators.json is ignored by listMaps().
    const reopenedStore = createWorkshopStore(ctx.dataDir);
    assert.deepEqual(await reopenedStore.listMaps(), []);

    // Static serving and traversal protection remain intact.
    const indexRes = await ctx.request("GET", "/");
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.text, /<title>Xiaolan<\/title>/);

    const traversalRes = await ctx.request("GET", "/..%2f..%2fpackage.json");
    assert.ok(traversalRes.status === 403 || traversalRes.status === 404);
    assert.ok(!traversalRes.text.includes("xiaolan-dispatcher"));
  } finally {
    await ctx.cleanup();
  }
});
