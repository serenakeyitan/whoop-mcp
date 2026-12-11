# WHOOP MCP（自己部署）

让你的 AI 助手（比如微信里的小塔）读**你自己**的 WHOOP 数据：睡眠、恢复、HRV、strain、运动。

> **用 Claude Code / Codex / Cursor 的话，让 agent 带你部署：** 在终端运行 `npx skills add serenakeyitan/whoop-mcp --skill whoop-deploy`，然后跟 agent 说「帮我部署 WHOOP MCP」。不想装也行，直接跟 agent 说：「读 https://github.com/serenakeyitan/whoop-mcp/blob/main/skills/whoop-deploy/SKILL.md ，照着帮我部署」。

- 部署在你自己的 Cloudflare 账号上，免费档就够。
- 用你自己在 WHOOP 建的开发者 app，数据不经过任何第三方服务器。
- 只读，不会改你的 WHOOP。
- 第一个连上的 WHOOP 账号会成为主人，之后别人拿到地址也连不上。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/serenakeyitan/whoop-mcp)

## 四步接上（约 10 分钟，在电脑上做）

1. **建 WHOOP 开发者 app**
   打开 https://developer-dashboard.whoop.com ，用你的 WHOOP 账号登录。第一次进要同意开发者条款、建一个 Team（名字随便）。然后新建 app：
   - 名字随便起，Privacy Policy 填你自己的任意网页。
   - Scopes 全勾：read:recovery、read:cycles、read:sleep、read:workout、read:profile、read:body_measurement。
   - Redirect URL 先填 `https://example.com/callback`，第 3 步再改。
   - 建好后记下 **Client ID** 和 **Client Secret**。

2. **一键部署**
   点上面的「Deploy to Cloudflare」，登录 Cloudflare，在表单里填 `WHOOP_CLIENT_ID` 和 `WHOOP_CLIENT_SECRET`，点部署。
   部署完会得到一个地址，像 `https://whoop-mcp.<你的子域>.workers.dev`。

3. **把回调地址填回 WHOOP**
   用浏览器打开上面的地址，页面会列出还差哪几步。把第 2 项那行 `…/callback` 加到 WHOOP app 的 Redirect URLs 里，保存。

4. **让小塔连上**
   把页面上第 3 项那行 `…/mcp` 发给小塔，说「帮我连这个 WHOOP MCP」。小塔会发来授权链接：先点「去 WHOOP 授权」，再在 WHOOP 登录、同意。
   在微信里打不开 WHOOP 登录页的话，点右上角「…」，选「在浏览器打开」。

连好以后问小塔：「我昨晚睡得怎么样？」

> **Client Secret 只填在 Cloudflare 的页面上，不要发到任何聊天里。** 发出去了就去 WHOOP 后台删掉 app 重建一个。

## 工具

| 工具 | 做什么 |
|-|-|
| `whoop_today` | 昨晚睡眠、今天恢复（%、绿黄红区）、HRV、静息心率、今天 strain，和 7 天平均比 |
| `whoop_summary` | 最近 1-30 天，按天列：恢复、HRV、静息心率、血氧、皮温、睡眠阶段、strain、运动 |
| `whoop_profile` | 名字、身高、体重、最大心率 |

其他 MCP 客户端（Claude、Cursor 等）也能用：地址填 `…/mcp`，支持 OAuth 动态注册。

## 怎么工作的

这个 Worker 自己是一个 OAuth 授权服务器（[`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider)），登录环节交给 WHOOP：

1. 小塔来连，先自动注册，再把你带到确认页。
2. 你点「去 WHOOP 授权」，跳到 WHOOP 官方授权页。
3. WHOOP 把 token 交给这个 Worker，加密存在你自己的 Cloudflare KV 里。小塔只拿到访问这个 Worker 的 token，拿不到 WHOOP 的。
4. 小塔约每 45 分钟续一次期，Worker 顺带把 WHOOP 的 token 也续上。WHOOP 的 token 有效期是 1 小时，换一次旧的就作废。

## 可选设置

| 变量 | 说明 |
|-|-|
| `TIME_ZONE` | 按哪个时区切「一天」，默认 `Asia/Shanghai` |
| `ALLOWED_WHOOP_USER_ID` | 指定只允许哪个 WHOOP user id 连接。不填就是第一个连上的账号 |

换主人：在 Cloudflare 后台 → KV → 删掉 `owner:whoop_user_id` 这个键。

## 用命令行部署

```bash
npm install
npx wrangler deploy
npx wrangler secret put WHOOP_CLIENT_ID
npx wrangler secret put WHOOP_CLIENT_SECRET
```

## 注意

- 这是个人自用的工具，和 WHOOP 官方没有关系。用的时候要遵守 [WHOOP 开发者条款](https://developer.whoop.com/)。
- 数据解读不是医疗建议。
- 每个人用自己的 WHOOP 开发者 app、部署自己的一份，只连自己的 WHOOP。这样一份部署只服务一个人，碰不到 WHOOP 开发者 app 的 10 用户上限，也不需要过 WHOOP 审核。
