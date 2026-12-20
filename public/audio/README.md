# 音频资源

## 背景音乐

- `bgm/menu-theme.ogg`：由 `audio-source/bgm/maintheme.ogg` 压缩而来，用于主菜单、选关、创意工坊和信息页面。
- `bgm/game-theme.ogg`：由 `audio-source/bgm/ingame.ogg` 压缩而来，用于局内调度运营。
- `bgm/editor-theme.ogg`：由 `audio-source/bgm/editor.ogg` 压缩而来，用于自定义地图编辑器。

三段音乐均使用 OGG Opus、48 kHz 编码（主菜单与局内 80 kbps VBR 保持高保真音质，编辑器保留原压缩轨），并设置为循环播放。原始文件保留在 `audio-source/bgm/`，不会进入生产构建。

## 音效

以下音效由项目内脚本程序化生成，不包含第三方素材：

- `click.ogg`：通用按钮点击。
- `select.ogg`：普通选择与模式切换。
- `station.ogg`：地图站点选择。
- `dispatch.ogg`：拖车出发与装车。
- `arrive.ogg`：拖车到位与调运完成。
- `notification.ogg`：学生消息通知。
- `task.ogg`：任务确认与成功反馈。
- `warning.ogg`：等待取消、还车受阻等警告。
- `error.ogg`：操作失败与关卡失败。
- `complete.ogg`：关卡完成和结算。

音效源生成脚本位于 `scripts/generate-sfx.mjs`，发布使用文件位于 `sfx/` 并使用 OGG Opus 编码。
