# 《小蓝调度员》一体化服务端部署指南

`server/index.mjs` 是一个**零第三方依赖**的 Node.js 服务，运行后同时承担两项职责：
1. 托管 `npm run build` 生成的前端静态文件（`dist/`）；
2. 提供创意工坊社区地图接口（`/api/workshop/maps`），并将玩家上传的地图以独立 JSON 文件原子写入服务器磁盘。

因此你可以直接用它替代原来的纯静态网页服务，无需额外安装数据库或 Express 等依赖。

---

## 1. 网站面板单命令直接替换 `vite preview`（推荐）

`server/index.mjs` **已经内置前端静态托管**，因此不需要同时运行 `vite preview` 和后端两个进程。

在宝塔 / 1Panel / 小皮面板的 Node 项目设置中：
1. 确保项目根目录已经执行过 `npm run build`（生成 `dist/`）；
2. 点击**「读取启动选项」**；
3. 将启动选项从 `preview: vite preview` 切换为 **`start: node server/index.mjs --port 4173`**（或填自定义启动命令 `npm run start`），保存重启即可。

> 该命令沿用原有的 `4173` 端口，原来的 Nginx 反向代理与 SSL 域名配置无需做任何改动。

---

## 2. 命令行启动与环境变量

在服务器构建前端并启动服务（建议 Node.js 20+）：

```bash
npm ci
npm run build
npm start
```

`npm start` 默认监听 `4173` 端口（`npm run server` 默认监听 `8787` 端口），支持以下环境变量：

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `HOST` | `0.0.0.0` | 监听地址 |
| `PORT` | `8787` | 监听端口 |
| `XIAOLAN_DIST_DIR` | `./dist` | 前端构建产物目录 |
| `XIAOLAN_DATA_DIR` | `./data/workshop-maps` | 社区地图 JSON 存储目录 |

> 建议把 `XIAOLAN_DATA_DIR` 指向项目目录外的持久化目录（例如 `/var/lib/xiaolan/workshop-maps`），这样重新拉取代码或覆盖 `dist/` 时不会影响已上传的社区地图。

---

## 2. 使用 systemd 常驻运行（示例）

创建 `/etc/systemd/system/xiaolan.service`：

```ini
[Unit]
Description=Xiaolan Dispatcher Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/xiaolan-sim
Environment=PORT=8787
Environment=XIAOLAN_DATA_DIR=/var/lib/xiaolan/workshop-maps
ExecStart=/usr/bin/node /opt/xiaolan-sim/server/index.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

启用服务：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now xiaolan
```

---

## 3. Nginx HTTPS 反向代理示例

将线上域名 `https://xiaolan.20050730.xyz` 反代到本机 `127.0.0.1:8787`，即可同时服务网页端与 Android APK 的联网读写：

```nginx
server {
    listen 443 ssl http2;
    server_name xiaolan.20050730.xyz;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 4. 接口、身份认领与站长管理

### 开放接口
- `GET /api/health`：返回 `{ ok: true, version, communityMaps }`，可用于健康检查。
- `GET /api/workshop/maps`：返回所有社区地图列表（按上传时间倒序）。
- `POST /api/workshop/auth`：凭 `{ author, passcode }` 找回已有创作者身份并签发会话 Token（连续输错 5 次冷却 10 分钟）。
- `POST /api/workshop/maps`：校验路网连通性与内容指纹后保存新地图；首次使用某昵称时自动绑定所设管理口令（`scrypt` 加盐哈希保存），防止同名冒用。
- `PUT /api/workshop/maps/:id`：校验创作者身份后覆盖更新自己的地图（保留原 ID、发布时间与下载次数）。
- `DELETE /api/workshop/maps/:id`：创作者撤回自己上传的地图，或站长通过 `X-Admin-Token` 下架。
- `POST /api/workshop/maps/:id/download`：累加下载计数。

### 站长应急管理（`XIAOLAN_ADMIN_TOKEN`）

启动服务时若设置环境变量 `XIAOLAN_ADMIN_TOKEN=你的管理员密钥`，即可直接通过 HTTP 管理接口处理违规地图或协助重置遗忘口令的昵称：

```bash
# 强制下架指定社区地图
curl -X DELETE https://xiaolan.20050730.xyz/api/workshop/maps/<mapId> \
  -H "X-Admin-Token: 你的管理员密钥"

# 清除某个昵称的认领记录（便于原作者重新设定口令，不影响已存地图）
curl -X DELETE https://xiaolan.20050730.xyz/api/workshop/admin/creators/<昵称> \
  -H "X-Admin-Token: 你的管理员密钥"
```

### 数据文件说明
- 社区地图保存在 `XIAOLAN_DATA_DIR/<id>.json`；
- 创作者昵称认领与口令哈希保存在 `XIAOLAN_DATA_DIR/_creators.json`（备份时请一并备份）。
