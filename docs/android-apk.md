# 《小蓝调度员》Android APK 打包与发布指南

本项目通过 **Capacitor 7** 将前端产物（`dist/`）内嵌为完全离线可玩的独立 Android 应用，并通过 **GitHub Actions** 在云端自动编译输出 `.apk`，本机无需安装 Android Studio。

---

## 1. 云端一键构建 APK（无需配置密钥即可运行）

1. 将代码推送到 GitHub 仓库（`main` 分支）。
2. 打开 GitHub 仓库页面的 **Actions → Build Android APK → Run workflow**：
   - `release`（默认）：产出发布构建。未配置签名 Secrets 时会使用临时调试签名，文件名形如 `xiaolan-dispatcher-v0.2.3-android-debugsigned.apk`，可直接下载并在真机安装测试。
   - `debug`：产出调试包 `xiaolan-dispatcher-v0.2.3-android-debug.apk`。
3. 当向 GitHub 推送 `v*` 标签（例如 `v0.2.4`）时，工作流会自动编译并在对应 **GitHub Release** 页面附加 APK 附件。

---

## 2. 配置永久正式签名（推荐公开分发前完成）

> 同一个正式 keystore 签名后，玩家后续升级新版 APK 时可直接覆盖安装、保留本地关卡进度和存档；若一直用临时调试签名，不同构建环境产出的 APK 可能无法覆盖安装。

### 生成签名密钥（仅需一次）

在安装有 JDK 的环境（或 Git Bash / WSL）执行：

```bash
keytool -genkeypair -v \
  -keystore xiaolan-release.keystore \
  -alias xiaolan \
  -keyalg RSA -keysize 2048 -validity 10000
```

切勿将 `.keystore` / `.jks` 文件提交到 Git 仓库（`.gitignore` 已自动忽略）。

### 在 GitHub 仓库添加 4 个 Secrets

进入 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret**：

| Secret 名称 | 说明 |
| :--- | :--- |
| `ANDROID_KEYSTORE_BASE64` | `xiaolan-release.keystore` 的 Base64 单行文本（PowerShell 可运行 `[Convert]::ToBase64String([IO.File]::ReadAllBytes('xiaolan-release.keystore'))` 生成） |
| `ANDROID_KEYSTORE_PASSWORD` | 生成密钥时设置的 Keystore 密码 |
| `ANDROID_KEY_ALIAS` | 密钥别名（例如 `xiaolan`） |
| `ANDROID_KEY_PASSWORD` | Key 密码 |

配置完成后，再触发 `release` 构建即可产出正式签名包 `xiaolan-dispatcher-v<version>-android.apk`。

---

## 3. 本机 `adb` 真机安装与调试

如果电脑已连接手机并开启 USB 调试（本机已有 `adb`）：

```powershell
adb install -r .\xiaolan-dispatcher-v0.2.3-android.apk
```

查看 WebView 日志：

```powershell
adb logcat -s Capacitor Console
```

---

## 4. 已集成的移动端原生适配

- **离线独立运行**：内置关卡、工坊精选地图、编辑器与合成音效全部打包在 APK 本地。
- **JSON 地图导出与导入**：工坊下载、编辑器导出、调试台导出自动调用系统分享面板（用户取消或无分享目标时安全降级保存至 `Documents/XiaolanDispatcher/`）。
- **物理 / 手势返回键**：按优先级逐层关闭弹窗/子页面，局内触发退出确认框，主菜单 2 秒内双击退出应用。
- **后台自动保护**：切后台或锁屏时自动暂停 BGM 与局内模拟并立即保存快照，切回前台保持暂停并提示。
- **主题与状态栏联动**：系统状态栏与浅/深色主题同步切换，外部链接调起系统浏览器打开。

---

## 5. 日后接入社区功能与在线地图下载的注意事项

1. **接口使用 HTTPS**：Android 默认禁止明文 HTTP 请求，日后社区后端和地图下载接口应配置 SSL 证书走 HTTPS，并通过独立的环境变量指定完整域名。
2. **CORS 白名单**：Capacitor Android 页面来源为 `https://localhost`，服务端 CORS 需放行 `https://localhost` 与 Web 站点域名。
3. **版本兼容字段**：在线地图清单建议附带 `minAppVersion`，便于旧版 APK 友好提示升级。
