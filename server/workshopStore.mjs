import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const MAX_NAME_CHARS = 40;
const MAX_AUTHOR_CHARS = 24;
const MAX_DESCRIPTION_CHARS = 240;
const MIN_PASSCODE_CHARS = 4;
const MAX_PASSCODE_CHARS = 32;
const MAX_STATIONS = 80;
const MAX_EDGES = 240;
const MAX_EDGE_POINTS = 60;
const MAX_DEMAND_WINDOWS = 24;
const MAX_DECORATIONS = 300;
const DEFAULT_MAX_TOTAL_MAPS = 500;
const MAX_SESSION_TOKENS = 10;
const AUTH_FAIL_LIMIT = 5;
const AUTH_FAIL_WINDOW_MS = 10 * 60 * 1000;
const SAFE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{3,80}$/i;
const RESERVED_NAMES = new Set([
  "小蓝官方",
  "官方",
  "管理员",
  "系统",
  "小蓝调度员",
  "admin",
  "administrator",
  "official",
  "system",
  "moderator",
  "root",
]);

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

export class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = "AuthError";
  }
}

export class ForbiddenError extends Error {
  constructor(message) {
    super(message);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConflictError";
  }
}

export class RateLimitError extends Error {
  constructor(message) {
    super(message);
    this.name = "RateLimitError";
  }
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertValid(condition, message) {
  if (!condition) {
    throw new ValidationError(message);
  }
}

function normalizeText(value, fieldLabel, { required = false, maxChars }) {
  assertValid(value === undefined || typeof value === "string", `${fieldLabel}格式无效`);
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (required) {
    assertValid(trimmed.length > 0, `请填写${fieldLabel}`);
  }
  const charCount = [...trimmed].length;
  assertValid(charCount <= maxChars, `${fieldLabel}不能超过 ${maxChars} 个字`);
  return trimmed;
}

function normalizeAuthorKey(author) {
  return author.trim().toLowerCase();
}

function assertAuthorAllowed(author) {
  const key = normalizeAuthorKey(author);
  if (
    RESERVED_NAMES.has(key) ||
    key.includes("小蓝官方") ||
    key.includes("管理员")
  ) {
    throw new ValidationError("该昵称为系统保留称呼，请更换其他昵称");
  }
  return key;
}

function assertPasscodeValid(passcode) {
  if (typeof passcode !== "string" || passcode.length === 0) {
    throw new AuthError(`请输入 ${MIN_PASSCODE_CHARS}–${MAX_PASSCODE_CHARS} 位管理口令`);
  }
  const count = [...passcode].length;
  if (count < MIN_PASSCODE_CHARS || count > MAX_PASSCODE_CHARS) {
    throw new ValidationError(`管理口令长度需为 ${MIN_PASSCODE_CHARS}–${MAX_PASSCODE_CHARS} 个字符`);
  }
  return passcode;
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hashPasscode(passcode, salt) {
  return crypto.scryptSync(passcode, salt, 32).toString("hex");
}

function verifyPasscode(passcode, salt, expectedHex) {
  const derived = Buffer.from(hashPasscode(passcode, salt), "hex");
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function computeContentHash(level) {
  const stations = [...level.stations]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((s) => ({
      id: s.id,
      x: Math.round(s.position.x * 100),
      y: Math.round(s.position.y * 100),
      capacity: s.capacity,
      kind: s.kind,
      isIntersection: Boolean(s.isIntersection),
    }));
  const edges = [...level.edges]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => ({
      from: e.from,
      to: e.to,
      arterial: Boolean(e.arterial),
      minutes: Math.round(e.minutes * 1000),
      points: e.points.map((p) => [Math.round(p.x * 100), Math.round(p.y * 100)]),
    }));
  return sha256Hex(
    JSON.stringify({
      w: level.coordinateSystem.width,
      h: level.coordinateSystem.height,
      start: level.startMinute,
      end: level.endMinute,
      funds: level.startingFunds,
      stations,
      edges,
      demandWindows: level.demandWindows,
      unit: level.unit,
    }),
  );
}

export function validateLevelPayload(input) {
  assertValid(isPlainObject(input), "地图配置必须是对象");
  assertValid(input.schemaVersion === 1, "不支持的地图版本（schemaVersion 必须为 1）");
  assertValid(isPlainObject(input.coordinateSystem), "缺少画布尺寸配置");

  const { width, height, precision } = input.coordinateSystem;
  assertValid(
    typeof width === "number" && Number.isFinite(width) && width >= 200 && width <= 6000 &&
      typeof height === "number" && Number.isFinite(height) && height >= 200 && height <= 6000,
    "画布宽高必须在 200 到 6000 之间",
  );
  assertValid(
    Number.isInteger(precision) && precision >= 0 && precision <= 10,
    "坐标精度必须为 0 到 10 的整数",
  );

  for (const [key, label] of [
    ["startMinute", "开始时间"],
    ["endMinute", "结束时间"],
    ["startingFunds", "起始资金"],
    ["bankruptcyLine", "破产线"],
    ["simulationStepMinutes", "模拟步长"],
    ["complaintFailure", "投诉阈值"],
  ]) {
    assertValid(
      typeof input[key] === "number" && Number.isFinite(input[key]),
      `${label}必须是有效数字`,
    );
  }
  assertValid(input.endMinute > input.startMinute, "关卡结束时间必须晚于开始时间");
  assertValid(input.simulationStepMinutes > 0, "模拟步长必须大于 0");
  assertValid(input.complaintFailure > 0, "投诉阈值必须大于 0");
  assertValid(input.startingFunds > input.bankruptcyLine, "起始资金必须高于破产线");

  assertValid(isPlainObject(input.unit), "缺少车队与运营参数配置");
  assertValid(
    typeof input.unit.truckName === "string" && input.unit.truckName.trim().length > 0,
    "缺少货车名称",
  );
  assertValid(isPlainObject(input.tutorial), "缺少关卡说明配置");

  assertValid(Array.isArray(input.stations), "缺少站点列表");
  assertValid(
    input.stations.length >= 2 && input.stations.length <= MAX_STATIONS,
    `站点数量需在 2 到 ${MAX_STATIONS} 个之间`,
  );

  const stationIds = new Set();
  const operationalStations = [];
  for (const station of input.stations) {
    assertValid(isPlainObject(station), "站点数据格式无效");
    assertValid(typeof station.id === "string" && station.id.length > 0, "站点缺少 id");
    assertValid(!stationIds.has(station.id), `站点 id 重复：${station.id}`);
    stationIds.add(station.id);
    assertValid(
      typeof station.name === "string" && station.name.trim().length > 0 &&
        typeof station.shortName === "string" && station.shortName.trim().length > 0,
      `站点 ${station.id} 缺少名称`,
    );
    assertValid(
      Number.isSafeInteger(station.capacity) && station.capacity > 0,
      `站点 ${station.id} 容量必须为正整数`,
    );
    assertValid(
      isPlainObject(station.position) &&
        typeof station.position.x === "number" && Number.isFinite(station.position.x) &&
        station.position.x >= 0 && station.position.x <= width &&
        typeof station.position.y === "number" && Number.isFinite(station.position.y) &&
        station.position.y >= 0 && station.position.y <= height,
      `站点 ${station.id} 坐标无效或超出画布`,
    );
    if (!station.isIntersection) {
      operationalStations.push(station);
    }
  }
  assertValid(operationalStations.length >= 2, "至少需要 2 个非路口站点");

  assertValid(Array.isArray(input.edges), "缺少道路列表");
  assertValid(
    input.edges.length >= 1 && input.edges.length <= MAX_EDGES,
    `道路数量需在 1 到 ${MAX_EDGES} 条之间`,
  );

  const edgeIds = new Set();
  const adjacency = new Map();
  for (const id of stationIds) adjacency.set(id, []);

  for (const edge of input.edges) {
    assertValid(isPlainObject(edge), "道路数据格式无效");
    assertValid(typeof edge.id === "string" && edge.id.length > 0, "道路缺少 id");
    assertValid(!edgeIds.has(edge.id), `道路 id 重复：${edge.id}`);
    edgeIds.add(edge.id);
    assertValid(typeof edge.arterial === "boolean", `道路 ${edge.id} 缺少 arterial 标记`);
    assertValid(
      typeof edge.from === "string" && stationIds.has(edge.from) &&
        typeof edge.to === "string" && stationIds.has(edge.to) &&
        edge.from !== edge.to,
      `道路 ${edge.id} 的起点或终点站点无效`,
    );
    assertValid(
      Array.isArray(edge.points) && edge.points.length >= 2 && edge.points.length <= MAX_EDGE_POINTS,
      `道路 ${edge.id} 折点数量需在 2 到 ${MAX_EDGE_POINTS} 个之间`,
    );
    for (const point of edge.points) {
      assertValid(
        isPlainObject(point) &&
          typeof point.x === "number" && Number.isFinite(point.x) &&
          typeof point.y === "number" && Number.isFinite(point.y),
        `道路 ${edge.id} 包含无效折点坐标`,
      );
    }
    assertValid(
      typeof edge.minutes === "number" && Number.isFinite(edge.minutes) && edge.minutes > 0,
      `道路 ${edge.id} 的通行时间必须大于 0`,
    );
    adjacency.get(edge.from).push(edge.to);
    adjacency.get(edge.to).push(edge.from);
  }

  // BFS road connectivity check across all non-intersection stations
  const visited = new Set();
  const queue = [operationalStations[0].id];
  visited.add(operationalStations[0].id);
  while (queue.length > 0) {
    const current = queue.shift();
    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  const disconnected = operationalStations.filter((station) => !visited.has(station.id));
  assertValid(
    disconnected.length === 0,
    `路网未连通，以下站点无法到达：${disconnected.slice(0, 3).map((s) => s.name).join("、")}`,
  );

  assertValid(
    Array.isArray(input.demandWindows) &&
      input.demandWindows.length >= 1 &&
      input.demandWindows.length <= MAX_DEMAND_WINDOWS,
    `客流时段数量需在 1 到 ${MAX_DEMAND_WINDOWS} 个之间`,
  );

  if (input.decorations !== undefined) {
    assertValid(
      Array.isArray(input.decorations) && input.decorations.length <= MAX_DECORATIONS,
      `装饰元素不能超过 ${MAX_DECORATIONS} 个`,
    );
  }
}

export function createWorkshopStore(dataDir, { maxTotalMaps = DEFAULT_MAX_TOTAL_MAPS } = {}) {
  let writeQueue = Promise.resolve();
  const authFailures = new Map();

  function enqueue(fn) {
    const task = writeQueue.then(fn, fn);
    writeQueue = task.catch(() => {});
    return task;
  }

  async function ensureDir() {
    await fs.mkdir(dataDir, { recursive: true });
  }

  function filePathFor(id) {
    if (!SAFE_ID_PATTERN.test(id)) {
      return null;
    }
    const resolved = path.resolve(dataDir, `${id}.json`);
    const base = path.resolve(dataDir);
    if (!resolved.startsWith(base + path.sep)) {
      return null;
    }
    return resolved;
  }

  function creatorsFilePath() {
    return path.resolve(dataDir, "_creators.json");
  }

  async function writeAtomic(filePath, data) {
    await ensureDir();
    const tempPath = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2) + "\n", "utf8");
    await fs.rename(tempPath, filePath);
  }

  async function readCreatorsRegistry() {
    await ensureDir();
    try {
      const text = await fs.readFile(creatorsFilePath(), "utf8");
      const parsed = JSON.parse(text);
      return isPlainObject(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function checkAuthCooldown(ip, authorKey) {
    const bucketKey = `${ip}|${authorKey}`;
    const now = Date.now();
    const recent = (authFailures.get(bucketKey) ?? []).filter(
      (ts) => now - ts < AUTH_FAIL_WINDOW_MS,
    );
    if (recent.length >= AUTH_FAIL_LIMIT) {
      authFailures.set(bucketKey, recent);
      throw new RateLimitError("管理口令错误次数过多，请 10 分钟后再试");
    }
  }

  function recordAuthFailure(ip, authorKey) {
    const bucketKey = `${ip}|${authorKey}`;
    const now = Date.now();
    const recent = (authFailures.get(bucketKey) ?? []).filter(
      (ts) => now - ts < AUTH_FAIL_WINDOW_MS,
    );
    recent.push(now);
    authFailures.set(bucketKey, recent);
  }

  function clearAuthFailures(ip, authorKey) {
    authFailures.delete(`${ip}|${authorKey}`);
  }

  async function authenticateCreator({
    author,
    passcode,
    sessionToken,
    ip = "unknown",
    allowAutoClaim = false,
  }) {
    const registry = await readCreatorsRegistry();
    const trimmedAuthor = typeof author === "string" ? author.trim() : "";

    if (typeof sessionToken === "string" && sessionToken.trim().length > 0) {
      const tokenHash = sha256Hex(sessionToken.trim());
      for (const [key, entry] of Object.entries(registry)) {
        if (!isPlainObject(entry) || !Array.isArray(entry.sessionTokens)) continue;
        if (!entry.sessionTokens.includes(tokenHash)) continue;
        // If caller explicitly passed a different nickname, fall through to passcode auth/claim for that nickname.
        if (trimmedAuthor && normalizeAuthorKey(trimmedAuthor) !== key) {
          break;
        }
        return {
          creator: { id: entry.id, name: entry.name },
          sessionToken: null,
        };
      }
      if (!trimmedAuthor && !passcode) {
        throw new AuthError("创作者身份已失效，请使用昵称和管理口令重新找回");
      }
    }

    const cleanAuthor = normalizeText(author, "作者姓名", {
      required: true,
      maxChars: MAX_AUTHOR_CHARS,
    });
    const authorKey = assertAuthorAllowed(cleanAuthor);
    const existing = isPlainObject(registry[authorKey]) ? registry[authorKey] : null;

    if (existing) {
      checkAuthCooldown(ip, authorKey);
      const cleanPasscode = assertPasscodeValid(passcode);
      if (!verifyPasscode(cleanPasscode, existing.salt, existing.passcodeHash)) {
        recordAuthFailure(ip, authorKey);
        throw new AuthError("该昵称已被认领；若你是原作者请输入正确的管理口令，否则请更换昵称");
      }
      clearAuthFailures(ip, authorKey);
      const newToken = crypto.randomBytes(24).toString("base64url");
      const nextTokens = [
        ...(Array.isArray(existing.sessionTokens) ? existing.sessionTokens : []),
        sha256Hex(newToken),
      ].slice(-MAX_SESSION_TOKENS);
      registry[authorKey] = {
        ...existing,
        sessionTokens: nextTokens,
      };
      await writeAtomic(creatorsFilePath(), registry);
      return {
        creator: { id: existing.id, name: existing.name },
        sessionToken: newToken,
      };
    }

    if (!allowAutoClaim) {
      throw new NotFoundError("尚未找到该昵称的认领记录，首次使用请直接在编辑器上传地图认领");
    }

    const cleanPasscode = assertPasscodeValid(passcode);
    const salt = crypto.randomBytes(16).toString("hex");
    const newToken = crypto.randomBytes(24).toString("base64url");
    const creatorId = `creator-${sha256Hex(authorKey).slice(0, 12)}`;
    registry[authorKey] = {
      id: creatorId,
      name: cleanAuthor,
      salt,
      passcodeHash: hashPasscode(cleanPasscode, salt),
      sessionTokens: [sha256Hex(newToken)],
      createdAt: new Date().toISOString(),
    };
    await writeAtomic(creatorsFilePath(), registry);
    return {
      creator: { id: creatorId, name: cleanAuthor },
      sessionToken: newToken,
    };
  }

  function normalizeStoredRecord(raw, { includeInternal = false } = {}) {
    if (!isPlainObject(raw) || typeof raw.id !== "string" || !isPlainObject(raw.level)) {
      return null;
    }
    if (!isPlainObject(raw.creator) || typeof raw.creator.name !== "string") {
      return null;
    }
    const base = {
      id: raw.id,
      source: "community",
      creator: {
        id: typeof raw.creator.id === "string" ? raw.creator.id : `creator-${raw.id}`,
        name: raw.creator.name,
      },
      createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date(0).toISOString(),
      ...(typeof raw.updatedAt === "string" ? { updatedAt: raw.updatedAt } : {}),
      downloads: Number.isSafeInteger(raw.downloads) && raw.downloads >= 0 ? raw.downloads : 0,
      level: raw.level,
    };
    if (includeInternal && typeof raw.contentHash === "string") {
      return { ...base, contentHash: raw.contentHash };
    }
    return base;
  }

  async function readAllRawRecords() {
    await ensureDir();
    const entries = await fs.readdir(dataDir, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json") || entry.name.startsWith("_")) continue;
      try {
        const text = await fs.readFile(path.join(dataDir, entry.name), "utf8");
        const normalized = normalizeStoredRecord(JSON.parse(text), { includeInternal: true });
        if (normalized) records.push(normalized);
      } catch {
        // Ignore malformed or half-written entries outside atomic writes.
      }
    }
    records.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return records;
  }

  async function listMaps() {
    const records = await readAllRawRecords();
    return records.map(({ contentHash: _hash, ...publicMap }) => publicMap);
  }

  async function getMap(id) {
    const filePath = filePathFor(id);
    if (!filePath) return null;
    try {
      const text = await fs.readFile(filePath, "utf8");
      return normalizeStoredRecord(JSON.parse(text));
    } catch {
      return null;
    }
  }

  function recoverCreator({ author, passcode, ip = "unknown" }) {
    return enqueue(async () => {
      const auth = await authenticateCreator({
        author,
        passcode,
        ip,
        allowAutoClaim: false,
      });
      const maps = await readAllRawRecords();
      const mapCount = maps.filter((item) => item.creator.id === auth.creator.id).length;
      return {
        creator: auth.creator,
        sessionToken: auth.sessionToken,
        mapCount,
      };
    });
  }

  function createMap(payload, { sessionToken, ip = "unknown" } = {}) {
    return enqueue(async () => {
      assertValid(isPlainObject(payload), "请求体必须是 JSON 对象");
      const name = normalizeText(payload.name, "地图名称", {
        required: true,
        maxChars: MAX_NAME_CHARS,
      });
      const description = normalizeText(payload.description, "地图简介", {
        required: false,
        maxChars: MAX_DESCRIPTION_CHARS,
      });

      validateLevelPayload(payload.level);

      const auth = await authenticateCreator({
        author: payload.author,
        passcode: payload.passcode,
        sessionToken,
        ip,
        allowAutoClaim: true,
      });

      const existingMaps = await readAllRawRecords();
      assertValid(
        existingMaps.length < maxTotalMaps,
        `服务器社区地图数量已达上限（${maxTotalMaps} 张）`,
      );

      const contentHash = computeContentHash(payload.level);
      const duplicate = existingMaps.find((item) => item.contentHash === contentHash);
      if (duplicate) {
        if (duplicate.creator.id === auth.creator.id) {
          throw new ConflictError("你已上传过相同路网与参数的地图；如需修改请直接选择「覆盖更新已有地图」");
        }
        throw new ConflictError("社区已存在路网与参数完全相同的地图，请勿重复上传");
      }

      const id = `community-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
      const createdAt = new Date().toISOString();
      const level = structuredClone(payload.level);
      level.id = id;
      level.name = name;
      level.subtitle = `${auth.creator.name} 创作`;
      level.description = description || `由 ${auth.creator.name} 上传的自定义校园调度地图。`;

      const record = {
        id,
        source: "community",
        creator: auth.creator,
        createdAt,
        downloads: 0,
        contentHash,
        level,
      };

      const filePath = filePathFor(id);
      if (!filePath) throw new Error("Failed to resolve map storage path");
      await writeAtomic(filePath, record);
      const { contentHash: _hash, ...publicMap } = record;
      return {
        map: publicMap,
        creator: auth.creator,
        sessionToken: auth.sessionToken,
      };
    });
  }

  function updateMap(id, payload, { sessionToken, ip = "unknown" } = {}) {
    return enqueue(async () => {
      assertValid(isPlainObject(payload), "请求体必须是 JSON 对象");
      const filePath = filePathFor(id);
      if (!filePath) throw new NotFoundError("未找到该社区地图");
      const existing = await getMap(id);
      if (!existing) throw new NotFoundError("未找到该社区地图");

      const auth = await authenticateCreator({
        author: payload.author ?? (sessionToken ? undefined : existing.creator.name),
        passcode: payload.passcode,
        sessionToken,
        ip,
        allowAutoClaim: false,
      });
      if (existing.creator.id !== auth.creator.id) {
        throw new ForbiddenError("只能更新自己上传的地图");
      }

      const name = normalizeText(payload.name, "地图名称", {
        required: true,
        maxChars: MAX_NAME_CHARS,
      });
      const description = normalizeText(payload.description, "地图简介", {
        required: false,
        maxChars: MAX_DESCRIPTION_CHARS,
      });
      validateLevelPayload(payload.level);

      const contentHash = computeContentHash(payload.level);
      const existingMaps = await readAllRawRecords();
      const duplicateOther = existingMaps.find(
        (item) => item.id !== existing.id && item.contentHash === contentHash,
      );
      if (duplicateOther) {
        throw new ConflictError("更新后的地图与社区已有地图完全重复");
      }

      const updatedAt = new Date().toISOString();
      const level = structuredClone(payload.level);
      level.id = existing.id;
      level.name = name;
      level.subtitle = `${auth.creator.name} 创作`;
      level.description = description || `由 ${auth.creator.name} 上传的自定义校园调度地图。`;

      const record = {
        id: existing.id,
        source: "community",
        creator: auth.creator,
        createdAt: existing.createdAt,
        updatedAt,
        downloads: existing.downloads,
        contentHash,
        level,
      };
      await writeAtomic(filePath, record);
      const { contentHash: _hash, ...publicMap } = record;
      return {
        map: publicMap,
        creator: auth.creator,
        sessionToken: auth.sessionToken,
      };
    });
  }

  function deleteMap(id, { sessionToken, author, passcode, isAdmin = false, ip = "unknown" } = {}) {
    return enqueue(async () => {
      const filePath = filePathFor(id);
      if (!filePath) throw new NotFoundError("未找到该社区地图");
      const existing = await getMap(id);
      if (!existing) throw new NotFoundError("未找到该社区地图");

      if (!isAdmin) {
        const auth = await authenticateCreator({
          author: author ?? (sessionToken ? undefined : existing.creator.name),
          passcode,
          sessionToken,
          ip,
          allowAutoClaim: false,
        });
        if (existing.creator.id !== auth.creator.id) {
          throw new ForbiddenError("只能撤回自己上传的地图");
        }
      }

      await fs.unlink(filePath);
      return { deletedId: id };
    });
  }

  function resetCreator(author) {
    return enqueue(async () => {
      const cleanAuthor = normalizeText(author, "作者姓名", {
        required: true,
        maxChars: MAX_AUTHOR_CHARS,
      });
      const authorKey = normalizeAuthorKey(cleanAuthor);
      const registry = await readCreatorsRegistry();
      if (!isPlainObject(registry[authorKey])) {
        throw new NotFoundError("未找到该昵称的认领记录");
      }
      delete registry[authorKey];
      await writeAtomic(creatorsFilePath(), registry);
      return { resetAuthor: cleanAuthor };
    });
  }

  function incrementDownload(id) {
    return enqueue(async () => {
      const filePath = filePathFor(id);
      if (!filePath) return null;
      let rawText;
      try {
        rawText = await fs.readFile(filePath, "utf8");
      } catch {
        return null;
      }
      const existing = normalizeStoredRecord(JSON.parse(rawText), { includeInternal: true });
      if (!existing) return null;
      const next = {
        ...existing,
        downloads: Math.min(Number.MAX_SAFE_INTEGER, (existing.downloads ?? 0) + 1),
      };
      await writeAtomic(filePath, next);
      const { contentHash: _hash, ...publicMap } = next;
      return publicMap;
    });
  }

  return {
    listMaps,
    getMap,
    recoverCreator,
    createMap,
    updateMap,
    deleteMap,
    resetCreator,
    incrementDownload,
  };
}
