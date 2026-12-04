import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const {
  dispatchBackPress,
  isAndroidApp,
  isNativeApp,
  registerBackHandler,
  sanitizeExportFilename,
} = await import(pathToFileURL(process.env.NATIVE_BRIDGE_TEST_BUNDLE).href);

const root = process.cwd();

test("sanitizeExportFilename strips invalid characters, handles empty names, and ensures .json suffix", () => {
  assert.equal(sanitizeExportFilename("西海岸校区 · 示例 01"), "西海岸校区 · 示例 01.json");
  assert.equal(sanitizeExportFilename("map.JSON"), "map.JSON");
  assert.equal(sanitizeExportFilename('bad/\\:*?"<>|name'), "bad_________name.json");
  assert.equal(sanitizeExportFilename("   ...   ", "fallback"), "fallback.json");
  assert.equal(sanitizeExportFilename("\u0000\u001fmap\u007f"), "map.json");
});

test("registerBackHandler and dispatchBackPress honor priority, LIFO order, fallthrough, and cleanup", () => {
  const calls = [];
  const offLow = registerBackHandler(() => {
    calls.push("low");
    return true;
  }, 10);
  const offMidPass = registerBackHandler(() => {
    calls.push("mid-pass");
    return false;
  }, 50);
  const offHighFirst = registerBackHandler(() => {
    calls.push("high-1");
    return false;
  }, 100);
  const offHighSecond = registerBackHandler(() => {
    calls.push("high-2");
    return true;
  }, 100);

  try {
    assert.equal(dispatchBackPress(), true);
    assert.deepEqual(calls, ["high-2"]);

    calls.length = 0;
    offHighSecond();
    assert.equal(dispatchBackPress(), true);
    assert.deepEqual(calls, ["high-1", "mid-pass", "low"]);

    calls.length = 0;
    offLow();
    assert.equal(dispatchBackPress(), false);
    assert.deepEqual(calls, ["high-1", "mid-pass"]);
  } finally {
    offLow();
    offMidPass();
    offHighFirst();
    offHighSecond();
  }
  assert.equal(dispatchBackPress(), false);
});

test("native platform checks safely return false in non-native Node/Web environments", () => {
  assert.equal(isNativeApp(), false);
  assert.equal(isAndroidApp(), false);
});

test("Capacitor config, Android project resources, and GitHub Actions workflow are properly configured", async () => {
  const capConfig = await readFile(resolve(root, "capacitor.config.ts"), "utf8");
  assert.match(capConfig, /appId:\s*"com\.huangdao\.xiaolandispatcher"/);
  assert.match(capConfig, /appName:\s*"小蓝调度员"/);
  assert.match(capConfig, /webDir:\s*"dist"/);

  const workflow = await readFile(resolve(root, ".github/workflows/android-apk.yml"), "utf8");
  assert.match(workflow, /npx cap sync android/);
  assert.match(workflow, /\.\/gradlew assembleRelease/);
  assert.match(workflow, /actions\/upload-artifact@v\d+/);
  assert.match(workflow, /softprops\/action-gh-release@v2/);

  const mainActivity = await readFile(
    resolve(root, "android/app/src/main/java/com/huangdao/xiaolandispatcher/MainActivity.java"),
    "utf8",
  );
  assert.match(mainActivity, /package com\.huangdao\.xiaolandispatcher;/);
  assert.match(mainActivity, /setMediaPlaybackRequiresUserGesture\(false\)/);
  assert.match(mainActivity, /OVER_SCROLL_NEVER/);

  const buildGradle = await readFile(resolve(root, "android/app/build.gradle"), "utf8");
  assert.match(buildGradle, /package\.json/);
  assert.match(buildGradle, /XIAOLAN_KEYSTORE_PATH/);

  const stringsXml = await readFile(resolve(root, "android/app/src/main/res/values/strings.xml"), "utf8");
  assert.match(stringsXml, /<string name="app_name">小蓝调度员<\/string>/);

  await access(resolve(root, "android/app/src/main/res/drawable/ic_launcher_foreground.xml"));
  await access(resolve(root, "android/app/src/main/res/drawable/ic_launcher_background.xml"));
  await access(resolve(root, "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png"));
  await access(resolve(root, "android/app/src/main/res/drawable/splash.png"));
});
