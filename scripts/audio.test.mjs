import assert from "node:assert/strict";
import test from "node:test";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();

async function assertOgg(path) {
  const absolute = resolve(root, path);
  const buffer = await readFile(absolute);
  assert.equal(buffer.subarray(0, 4).toString("ascii"), "OggS", `${path} 不是有效的 OGG 容器`);
  assert.ok(buffer.includes(Buffer.from("OpusHead")), `${path} 未使用 Opus 编码`);
  return buffer.length;
}

test("menu, game, and editor background music are separate compressed OGG assets", async () => {
  const menu = await assertOgg("public/audio/bgm/menu-theme.ogg");
  const game = await assertOgg("public/audio/bgm/game-theme.ogg");
  const editor = await assertOgg("public/audio/bgm/editor-theme.ogg");
  const menuSource = (await stat(resolve(root, "audio-source/bgm/maintheme.ogg"))).size;
  const gameSource = (await stat(resolve(root, "audio-source/bgm/ingame.ogg"))).size;
  const editorSource = (await stat(resolve(root, "audio-source/bgm/editor.ogg"))).size;
  assert.ok(menu < menuSource * 0.96, "主菜单音乐应小于原始文件");
  assert.ok(game < gameSource * 0.96, "游戏音乐应小于原始文件");
  assert.ok(editor < editorSource * 0.65, "编辑器音乐应显著小于原始文件");
});

test("all required interface and gameplay sound effects exist", async () => {
  const expected = [
    "click", "select", "station", "dispatch", "arrive",
    "notification", "task", "warning", "error", "complete",
  ];
  for (const name of expected) {
    const size = await assertOgg(`public/audio/sfx/${name}.ogg`);
    assert.ok(size > 200, `${name} 音效内容为空`);
  }
});

test("website favicon is available", async () => {
  const icon = await readFile(resolve(root, "public/favicon.svg"), "utf8");
  assert.match(icon, /<svg/);
  assert.match(icon, /小蓝|bike|path/i);
});
