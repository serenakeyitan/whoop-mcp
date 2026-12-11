---
name: whoop-deploy
description: "Walk the user through deploying their own WHOOP MCP (github.com/serenakeyitan/whoop-mcp) to their own Cloudflare account, then connecting it to their AI assistant (e.g. 小塔 in WeChat). Use when the user says 帮我部署 WHOOP MCP, 部署 whoop-mcp, 我想让小塔读我的 WHOOP, deploy WHOOP MCP, set up whoop-mcp."
---

# 帮用户部署他自己的 WHOOP MCP

目标：用户在**他自己的** Cloudflare 账号上跑一份 WHOOP MCP，用**他自己的** WHOOP 开发者 app，只连**他自己的** WHOOP。最后把 `/mcp` 地址发给小塔（或别的 AI 助手）连上。一份部署只服务一个人。

用用户的语言跟他说话（中文用户就说中文），一次只讲一步。能自己做的你直接做；标了 **【暂停】** 的地方必须停下来，等用户自己做完说「好了」再继续。

## 红线（每一条都要守）

- **只部署到用户自己的 Cloudflare 账号。** 用他自己 `wrangler login` 登录的账号。不要用、不要找、不要问任何别人的 Cloudflare / Vercel 账号、API token 或账号 ID；也没有「部署到小塔 / openTag 服务器」这个选项。用户问能不能部署到别处，就说这个模板只部署到他自己的账号。
- **Client Secret 永远不经过你。** 不让用户把它发进聊天；你不读、不复述、不写进任何文件、命令行参数、环境变量或 git。用户要是贴进了聊天：不要用，告诉他这个 Secret 已经不安全，去 WHOOP 开发者后台删掉 app 重建一个，用新的。Client ID 也让用户自己填，你不需要知道它。
- **只读 WHOOP。** 这个 MCP 只读数据，不改 WHOOP 里的任何东西。
- **不是医疗建议。** 数据解读只是解读，不做诊断。

## 第 0 步：前置检查

先检查，缺什么直接告诉用户，补齐了再往下走：

1. **Node.js 18 以上和 npm。** 运行 `node -v` 和 `npm -v`。没有的话让用户去 https://nodejs.org 装 LTS 版，装完重开终端。
2. **git。** 运行 `git --version`。没有的话 macOS 会提示装开发者工具，Windows 去 https://git-scm.com 装。
3. **WHOOP 会员。** 问用户：「你有在用的 WHOOP 吗？登录 WHOOP App 的账号和密码还记得吗？」没有 WHOOP 就没法继续。
4. **Cloudflare 账号。** 问用户有没有。没有就让他去 https://dash.cloudflare.com/sign-up 免费注册，验证邮箱。免费档就够用。

告诉用户整个过程大约 10 分钟，中间有两三次要他自己在浏览器里操作。

## 第 1 步：下载代码（你来做）

选一个用户能找到的位置（比如他的主目录），然后：

```bash
git clone https://github.com/serenakeyitan/whoop-mcp.git
cd whoop-mcp
npm install
```

后面所有命令都在这个 `whoop-mcp` 文件夹里运行。

## 第 2 步：登录 Cloudflare（你运行，用户在浏览器里点）

先看是不是已经登录了：

```bash
npx wrangler whoami
```

没登录的话运行 `npx wrangler login`。它会打开浏览器。

**【暂停】** 告诉用户：「浏览器里会打开 Cloudflare 的授权页，登录你自己的 Cloudflare 账号，点 Allow。好了跟我说。」

登录后再跑一次 `npx wrangler whoami`，把显示的账号邮箱念给用户，确认是**他自己的**账号。不是的话运行 `npx wrangler logout` 再重新登录。

## 第 3 步：部署（你来做）

```bash
npx wrangler deploy
```

第一次部署会自动创建存授权信息的 KV，不用管。输出最后会有一行 `https://whoop-mcp.<子域>.workers.dev`，这就是用户的地址，记下来，下面叫它 `<地址>`。

确认能打开：

```bash
curl -s <地址>/ | grep -o "你的 WHOOP MCP"
```

能打印出「你的 WHOOP MCP」就说明部署好了。然后把这两行给用户，后面要用：

- 回调地址：`<地址>/callback`
- MCP 地址：`<地址>/mcp`

## 第 4 步：建 WHOOP 开发者 app（用户自己做）

**【暂停】** 告诉用户照着做，做完说「好了」：

1. 打开 https://developer-dashboard.whoop.com ，用他平时登录 WHOOP 的账号登录。
2. 第一次进会让他同意开发者条款、建一个 Team，名字随便起。
3. 新建一个 app：
   - **Name**：随便，比如「我的 WHOOP」。
   - **Privacy Policy**：要填一个网址，填他自己的任意网页就行。
   - **Redirect URLs**：填第 3 步的回调地址 `<地址>/callback`，一字不差。
   - **Scopes**：6 个全勾：read:recovery、read:cycles、read:sleep、read:workout、read:profile、read:body_measurement。勾的时候点方框本身，有时点文字勾不上，保存前看一眼是不是都勾上了。
4. 保存后页面上会显示 **Client ID** 和 **Client Secret**。**先不要复制给你**，下一步他自己填。

## 第 5 步：填 Client ID 和 Secret（用户自己做）

这一步你不能替他输入，也不要看他输入的内容。给他两个办法，任选一个：

**办法 A：在他自己的终端里输入。** 让他打开一个新的终端窗口（不是你的对话框），然后运行（把路径换成第 1 步的实际位置，你直接给他写好完整的一行）：

```bash
cd <whoop-mcp 的完整路径> && npx wrangler secret put WHOOP_CLIENT_ID
```

提示输入时，粘贴 Client ID，回车。再运行：

```bash
npx wrangler secret put WHOOP_CLIENT_SECRET
```

粘贴 Client Secret，回车。输入的时候屏幕上不显示是正常的。

**办法 B：在 Cloudflare 网页上填。** 打开 https://dash.cloudflare.com → Workers 和 Pages → `whoop-mcp` → 设置 → 变量和机密 → 添加。类型选「密钥」，名字分别是 `WHOOP_CLIENT_ID` 和 `WHOOP_CLIENT_SECRET`，值粘贴进去，部署。

**【暂停】** 等用户说填好了。然后你来确认（这个命令只列名字，不显示值）：

```bash
npx wrangler secret list
```

两个名字都在就行。再打开 `<地址>/` 看第 1 项是不是变成 ✅（可以 `curl -s <地址>/ | grep -c "还没填"`，输出 0 就是填好了）。

## 第 6 步：连上小塔（用户自己做）

告诉用户：

1. 在微信里把 MCP 地址 `<地址>/mcp` 发给小塔，说「帮我连这个 WHOOP MCP」。
2. 小塔会发来一个授权链接。打开后先是「连接你的 WHOOP」页面，点「去 WHOOP 授权」，再登录 WHOOP、点同意。
3. 在微信里打不开 WHOOP 登录页的话，点右上角「…」，选「在浏览器打开」。
4. 连好后问小塔：「我昨晚睡得怎么样？」

**第一个连上的 WHOOP 账号会成为这份部署的主人**，之后别人拿到地址也连不上。所以让用户自己先连。

用的是别的 MCP 客户端（Claude、Cursor 等）的话，把 `<地址>/mcp` 当作远程 MCP 服务器加进去，它支持 OAuth 动态注册，会弹出同样的授权页。

## 排错

| 现象 | 原因和办法 |
|-|-|
| `wrangler deploy` 说没登录 / `Not logged in` / 认证错误 | 回到第 2 步，`npx wrangler login`。 |
| `wrangler deploy` 要求注册 workers.dev 子域 | 新账号第一次用 Workers 会这样。让用户打开 https://dash.cloudflare.com → Workers 和 Pages，按提示选一个子域，再部署一次。 |
| 授权时 WHOOP 页面报 redirect / `redirect_uri` 不匹配 | 第 4 步的 Redirect URL 没填对。必须和 `<地址>/callback` 一字不差：https、没有多余的斜杠或空格。 |
| 授权页显示「还没配置好」 | 第 5 步的两个密钥没填上或名字拼错。`npx wrangler secret list` 检查。 |
| 授权页显示「WHOOP 授权没有完成」，或 WHOOP 报 `invalid_client` | Client ID 或 Secret 填错了（多了空格、填反了）。重新做第 5 步。 |
| 连上了，但小塔说读不到睡眠 / 恢复 / 运动 | 第 4 步 scope 少勾了。回 WHOOP 后台把 6 个都勾上保存，然后在小塔那边重新授权一次。 |
| 授权页显示「这个 WHOOP 账号不能连接」 | 这份部署已经被另一个 WHOOP 账号连过了，见下面「换主人」。 |
| 链接过期 | 授权链接 10 分钟有效，让小塔再发一次。 |

**换主人**（比如先用错了账号）：

```bash
npx wrangler kv key delete "owner:whoop_user_id" --binding OAUTH_KV --remote
```

删掉后，下一个连上的 WHOOP 账号成为主人。

**删掉重来**：

```bash
npx wrangler delete
```

这会删掉 Worker。存授权信息的 KV 在 Cloudflare 网页上 Workers 和 Pages → KV 里手动删。WHOOP 那边去开发者后台删掉 app。小塔那边让它把 WHOOP MCP 断开。然后从第 3 步重新来。

## 做完时

跟用户确认三件事：地址能打开、两个密钥都填了、小塔能读到他昨晚的睡眠。提醒他：这份部署只给他自己用，地址可以不保密，但 Client Secret 不要给任何人。
