# 接口清单（后端可选）

前端在纯静态托管时也能用自带 Key 跑完全部 AI 功能；这份文档固定后端接口的形状，
部署 `server.mjs` 后前端会自动切回云端模式。

## 运行形态探测

    GET /api/health

    { "ok": true, "app": "evs", "backend": true, "version": "1.0.0" }

前端 `public/runtime.js` 用 1.2 秒超时请求它。404、超时、返回 HTML/JSON 里没有 `ok: true`，
都算静态模式。静态站不要把 `/api/*` 回退成 `index.html` 200，否则会误判。

## AI

### POST /api/ai

云端模式（不带 `provider`）：要求登录，按积分结算。

    {
      "task": "gloss",
      "items": [{ "w": "relatable", "ctx": "a relatable being" }]
    }

响应：

    {
      "ok": true,
      "mode": "cloud",
      "items": [{ "w": "relatable", "pos": "adj", "zh": "能让人共情的" }],
      "charged": 1,
      "balance": 99
    }

自带 Key 代理模式（带 `provider`）：不要求登录、不扣积分，不落共享缓存。

    {
      "task": "gloss",
      "items": [{ "w": "relatable", "ctx": "a relatable being" }],
      "provider": {
        "kind": "openai-compatible",
        "baseUrl": "https://api.deepseek.com",
        "model": "deepseek-chat",
        "apiKey": "sk-..."
      }
    }

响应：

    {
      "ok": true,
      "mode": "byok",
      "items": [{ "w": "relatable", "pos": "adj", "zh": "能让人共情的" }],
      "usage": {
        "promptTokens": 120,
        "completionTokens": 24,
        "totalTokens": 144,
        "costYuan": 0.0004,
        "priced": true
      }
    }

支持的 `task`：`gloss`、`grammar`、`phrase`、`translate`、`align`、`title`、`correct`。
错误码：400 参数错、401 云端未登录、402 积分不足、403 来源不合法、502 上游返回坏 JSON、
503 云端未配置 Key。BYOK 指向私网地址时返回 400 `private-provider`。

> 浏览器端（`public/ai-config.js`）在有 BYOK 服务商时**不调用这个接口**，而是直接请求
> `${baseUrl}/chat/completions`。上面的 `provider` 代理保留给不愿暴露 CORS 或需要统一出口的部署。

### GET /api/ai/status

    { "ok": true, "configured": true, "model": "deepseek-chat", "base": "https://api.deepseek.com",
      "promptVersion": "v7", "login": true, "byok": true, "cloud": true }

`configured` 只表示服务端有没有云端 Key，不代表用户有没有 BYOK。

## 账号、积分与历史（接口保留，前端主要用本地历史）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/register` | 内测关闭，返回 403 |
| POST | `/api/auth/login` | 管理员邮箱 + 密码，写 HttpOnly cookie |
| POST | `/api/auth/logout` | 清 cookie |
| GET | `/api/me` | 当前用户、套餐、积分、近 30 天用量、历史上限 |
| GET | `/api/history` | 服务端历史列表（受套餐上限影响；当前前端不调用） |
| POST | `/api/history` | 保存一份清单 `{ kind, title, autoTitle, payload }` |
| GET | `/api/history/:id` | 读一份清单 |
| DELETE | `/api/history/:id` | 删除 |
| GET | `/api/billing/plans` | 套餐与充值包（公开） |
| POST | `/api/billing/recharge` | 演示支付，直接入账 |
| POST | `/api/billing/subscribe` | 演示订阅，直接入账 |

纯静态模式没有后端，这些接口不存在；前端的历史走 `public/local-history.js` 的 localStorage。服务端历史接口仍保留给以后的管理端，当前前端不再调用。

### POST /api/ai（task: correct）

    { "task": "correct", "text": "Everyone knows teh good story." }

响应 `data.text` 是修正后的全文，`data.changes` 是 `[{ from, to, why }]`（最多 20 条）。
它只改拼写、大小写、标点、同形近词、漏字多字，不改写润色；云端会缓存同一段文本。

## 静态托管的最小要求

- 根目录有 `index.html`，跳到 `/public/home.html`。
- `.mjs` / `.js` 用 JavaScript MIME；`.webmanifest` 用 `application/manifest+json`。
- HTTPS（Service Worker / 安装）；`localhost` 例外。
- `/api/*` 返回 404，不要回退成首页 200。
