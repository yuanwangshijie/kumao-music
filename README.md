# 酷猫音乐

酷猫音乐（kumao-music）是基于 [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) 的个人 Web 音乐播放器，移动端优先。

## 功能

- 发现页：AI 推荐（场景 / 红心Radio / 小众Radio）、刷歌推荐、新歌速递、排行榜、推荐歌单
- 搜索歌曲、歌单/榜单详情
- 播放器：播放/暂停、上下首、进度拖动、歌词滚动、列表/单曲循环/随机播放、音质快捷切换、缓存、喜欢
- 歌曲评论：点赞数、二级回复展开、发送评论
- 歌曲收藏：列表和播放页可收藏/取消收藏到「我喜欢」
- 音质设置：标准 128kbps / 高品 320kbps / 无损 FLAC，无权益时自动回退标准
- 扫码登录、手机号验证码登录；登录后自动签到、领取 1 天畅听 VIP、升级概念版 VIP
- 记住上次播放：刷新后恢复歌曲、队列、进度与播放模式
- 离线缓存：播放时自动缓存当前歌，列表/榜单支持全部缓存，「我的」页查看/删除离线音乐；断网时有离线提示，仅可播放已缓存歌曲
- 版本更新：部署新版本后，已打开的页面会自动检测并强制刷新（保留当前路由，播放状态会恢复）
- 日间 / 夜间主题：默认跟随系统，可在「我的」右上角图标切换
- 本地播放历史
- 适配手机安全区与底部导航，桌面端居中显示

## 启动

需要 Node 18+ 与 Git（API 服务通过 GitHub 依赖安装）。

```bash
npm install
npm run api   # 终端 1：启动 API（3000，概念版 lite 模式）和媒体代理（3001）
npm run dev   # 终端 2：启动前端（http://localhost:5173）
```

手机访问：让手机与电脑处于同一局域网，打开终端输出的 `Network` 地址（Vite 已开启 `host: true`）。

## 构建部署

```bash
npm run build
```

`dist` 为纯静态文件。若 API 与前端不同域，构建时指定地址：

```bash
VITE_API_BASE=https://你的-api-域名 npm run build
```

API 服务已内置 CORS，可直接跨域调用。

离线缓存的音频下载走同源 `/media/` 代理（API 启动时会在 3001 端口起一个媒体代理）。非 Docker 部署时需要在 Nginx 里把 `/media/` 反代到 `http://127.0.0.1:3001/`；Docker 镜像内已经配置好。

## 安装到桌面（PWA）

构建后的站点在 HTTPS 或 localhost 下支持安装为独立应用：

- Chrome / Edge：地址栏的安装图标，或「我的」页点击“添加到桌面”
- iOS Safari：分享 → 添加到主屏幕

已提供 `manifest.webmanifest`、192/512 图标和 Service Worker，静态资源会做运行时缓存，API 请求不走缓存。

## Docker

镜像内已经包含前端 Nginx 和 API 服务，只需暴露 8080 端口，容器内 `/api` 会反代到 API 服务（3000 不对外）。

### 直接使用本仓库的 GHCR 镜像

Action 会把镜像推到 `ghcr.io/yuanwangshijie/kumao-music`，可以直接运行：

```bash
docker run -d --name kumao-music -p 8080:8080 ghcr.io/yuanwangshijie/kumao-music:latest
```

也可以直接使用仓库里的 `docker-compose.yml`，先把 `image` 改为你的镜像地址：

```yaml
services:
  kumao-music:
    image: ghcr.io/yuanwangshijie/kumao-music:latest
    container_name: kumao-music
    ports:
      - "8080:8080"
    restart: unless-stopped
```

```bash
docker compose up -d
```

### 本地构建

```bash
docker build -t kumao-music .
docker run -d --name kumao-music -p 8080:8080 kumao-music
```

访问 `http://服务器IP:8080`。

推送 `main` 分支或 `v*` 标签时，`.github/workflows/build.yml` 会自动构建并推送镜像到 `ghcr.io/yuanwangshijie/kumao-music`，同时更新 `latest`。首次使用需在仓库 Settings → Actions → General 中允许 workflow 写入 Packages。

镜像构建完成后会保留 `latest` 和最近 5 个旧版本用于回滚，Actions 运行历史不再自动删除。

## 开发与检查

```bash
npm install
npm run api     # 启动本地 API + 媒体代理
npm run dev     # 启动前端开发服务
npm run check   # 服务端语法检查 + 单元测试 + 生产构建
```

环境变量示例见 `.env.example`，常用项：

- `VITE_API_BASE` / `VITE_MEDIA_BASE`：前端请求的 API 与媒体代理基础路径，默认同源 `/api`、`/media`
- `API_PROXY_TARGET` / `MEDIA_PROXY_TARGET`：vite 开发代理目标
- `MEDIA_HOST` / `MEDIA_PORT` / `MEDIA_MAX_ACTIVE` / `MEDIA_MAX_BYTES` / `MEDIA_IDLE_TIMEOUT` / `UPSTREAM_TIMEOUT`：服务端媒体代理配置

## 说明

- 登录在「我的」页点击获取二维码，或使用手机号验证码登录。
- 音质在发现页右上角或播放页底部切换，高品和无损需要账号权益，拿不到地址时会自动回退为标准音质。
- 评论发送和收藏需要登录；评论点赞数只读（上游没有公开的点赞接口）。
- 离线缓存占用浏览器 IndexedDB 空间，首次需要联网缓存；播放时自动缓存默认关闭，可在发现页右上角音质设置中开启。
- 主题按钮按“夜间 → 日间 → 跟随系统”三态循环。
- 接口与登录态仅供学习交流，请勿用于商业用途。
