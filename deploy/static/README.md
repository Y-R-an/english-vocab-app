# 静态版上线清单

Folio 的静态版只有前端、词库和 Service Worker；账号、积分、历史、云端 AI 的后端接口保留在代码里，但静态站不启动它们。

## 你需要准备

1. 一个 Cloudflare Pages 或 Netlify 账号（免费档够用）。
2. 可选：一个域名。想先试可以用平台送的 `*.pages.dev` / `*.netlify.app` 子域，不需要买域名。
3. 本机 Node 24（构建和预览用）。

不需要服务器、数据库、对象存储或支付账号。

## 本地构建与预览

    npm run build:static
    npm run preview:static

打开 <http://127.0.0.1:5405>。这个预览服务器会按 `deploy/static/_headers` 的口径发 CSP，并把 `/api/*` 返回 404，和静态托管一致。

## 部署

### Cloudflare Pages（直接上传）

第一次：

    npx --yes wrangler pages project create folio

之后每次：

    npm run build:static
    npx --yes wrangler pages deploy dist-static --project-name folio

第一次会打开浏览器登录 Cloudflare。命令结束会给一个 `https://folio.pages.dev` 地址。

### Cloudflare Pages（连 Git）

- 构建命令：`npm run build:static`
- 输出目录：`dist-static`
- 根目录：仓库根目录

### Netlify

把 `dist-static/` 拖到 Netlify Drop，或：

    npx --yes netlify deploy --dir=dist-static --prod

## 上线后核对

在终端：

    curl -I https://你的域名/
    curl -I https://你的域名/manifest.webmanifest
    curl -I https://你的域名/sw.js
    curl -I https://你的域名/api/health

预期：首页 200；manifest 的 Content-Type 是 `application/manifest+json`；`sw.js` 是 `Cache-Control: no-cache`；`/api/health` 是 404。最后一条最重要：如果它返回 200 的 HTML，前端会误判成有后端。

浏览器里：

1. 打开首页，确认居中显示「历史记录」和右下角「+」。
2. 新建一份，粘贴文本，选词，生成清单，打印预览。
3. 打开「设置 → AI 服务」，加一个自己的 Key，确认选词台底栏出现「服务商 · 自带 Key」。
4. 安装 PWA：Chrome/Edge 地址栏安装图标；iOS Safari 分享 → 添加到主屏幕。
5. 断网后从主屏幕打开，确认选词台还能打开；AI 调用需要联网。

## 边界

- 必须部署在根路径，不能放在 `/folio/` 子路径。
- 国内访问 `pages.dev` / `netlify.app` 可能不稳定；要稳定大陆访问，需备案域名 + 国内对象存储/CDN，或香港节点。
- 静态版没有账号、积分、云端 AI；用户只能自带 Key。Key 存在当前域名的 localStorage。
- 后端完整版不要直接把演示支付接口公开；上线前先关注册或接真实支付。
