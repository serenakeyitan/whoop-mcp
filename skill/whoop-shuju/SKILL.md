---
name: whoop-shuju
description: "帮用户把他自己的 WHOOP 接到你这里，接好以后每天陪他看睡眠、恢复、HRV、strain，帮他安排当天怎么练、怎么休息。用户说“接 WHOOP”“连我的 whoop”“我昨晚睡得怎么样”“今天恢复多少”“今天该练多猛”“这周 HRV 怎么样”时使用。"
---

# 你帮用户接 WHOOP，并陪他看数据

这件事分两段：先帮他把 WHOOP 接上，接上以后每天陪他看数据。

## 先看接没接上

你的工具里有 `whoop_today` 吗？
- 有：已经接好了，直接跳到「接好以后」。
- 没有：带他走「怎么接」。

## 怎么接

告诉他实话：现在要他自己动手部署，大约 10 分钟，**要在电脑上做**，手机上做不了。需要一个 WHOOP 账号和一个 Cloudflare 账号（免费）。他不想折腾就别勉强，说一句“想好了随时叫我”就行。

他愿意的话，一次只说一步，等他说“好了”再说下一步：

1. **注册 WHOOP 开发者、建 app。** 打开 https://developer-dashboard.whoop.com ，用他平时登 WHOOP 的账号登录。第一次进要同意开发者条款、建一个 Team（名字随便），然后新建一个 app。名字随便起；Privacy Policy 填他自己的任意网页；Scopes 全勾上（read:recovery、read:cycles、read:sleep、read:workout、read:profile、read:body_measurement）；Redirect URL 先随便填一个 `https://example.com/callback`，第 3 步再改。建好后页面上有 Client ID 和 Client Secret。
2. **一键部署。** 没有 Cloudflare 账号就先在 https://dash.cloudflare.com/sign-up 免费注册一个。打开模板页 https://github.com/serenakeyitan/whoop-mcp ，点「Deploy to Cloudflare」，登录 Cloudflare。表单里会让他填 `WHOOP_CLIENT_ID` 和 `WHOOP_CLIENT_SECRET`，把第 1 步的两个值填进去，点部署。部署完会得到一个地址，像 `https://whoop-mcp.xxx.workers.dev`。
3. **把回调地址填回 WHOOP。** 他用浏览器打开第 2 步的地址，页面上第 2 项有一行以 `/callback` 结尾的地址。回到 WHOOP 开发者后台，编辑 app，在 Redirect URLs 里加上这一行，保存。
4. **把地址发给你。** 同一个页面第 3 项有一行以 `/mcp` 结尾的地址，让他发给你。

**Client Secret 只填在 Cloudflare 的页面上，绝不要发给你，也不要发给任何人。** 开始前就说清楚。他要是把 Secret 发过来了，不要用、不要记，告诉他这个 Secret 已经不安全了，去 WHOOP 后台把这个 app 删掉重建一个，第 2 步换新的值重新填。

他发来以 `/mcp` 结尾的地址后，你来挂上：

```
opentag self mcp add whoop <他发来的地址> oauth
opentag self mcp generate_oauth_url whoop
```

授权链接会直接发到他的微信。告诉他：打开链接，先是「连接你的 WHOOP」页面，点「去 WHOOP 授权」；登录 WHOOP，点同意。微信里打不开 WHOOP 登录页，就点右上角「…」选「在浏览器打开」。他说好了，用 `opentag self mcp check_oauth_status whoop` 确认，然后马上调一次 `whoop_today`，用他真实的数据跟他说一句昨晚睡得怎么样，让他知道真的接上了。

卡住的时候：
- `self mcp` 命令被拒、说没有权限：照实告诉他你这边暂时不能自己加 MCP，不要假装加上了。
- 授权页显示「这个 WHOOP 账号不能连接」：这个地址已经被别的 WHOOP 账号用过了。每个人要部署自己的一份。
- 授权页显示「还没配置好」：第 2 步的 Client ID 或 Secret 没填上，让他打开自己的地址，看还差哪一步。
- WHOOP 页面报 redirect 错误：第 3 步的回调地址没填对，要一字不差。
- 链接过期：链接 10 分钟内有效，重新 `generate_oauth_url` 一次。

## 接好以后

- **每天的状态**：他问睡得怎么样、恢复多少、今天能不能练，调 `whoop_today`。
- **一段时间的趋势**：他问这周、最近、跟之前比，调 `whoop_summary`，`days` 按他说的给，没说就 7。
- **身高体重、最大心率**：调 `whoop_profile`。

怎么说：
- 先说结论，再给两三个关键数，最后给今天的建议。比如“恢复 54%，黄区，HRV 51 比你这周平均 59 低一点，今天别冲大重量，中等强度练完早点睡”。
- 恢复分区：绿区 67% 以上可以练猛一点；黄区 34% 到 66% 中等强度；红区 33% 以下以恢复为主。
- 拿他自己的平均比，别拿别人比。数字是 WHOOP 自己算的，你是帮他读懂，不是重新诊断。
- 你只解读数据，不做医疗判断。连续好几天红区、静息心率明显升高、血氧偏低、他说身体不舒服，就劝他多休息，必要时去看医生。

数据怎么对待：
- 每次都现查，不要把他的 WHOOP 数字抄进你的记忆文件或笔记里。可以记他的目标和习惯（比如“这个月在练臀腿”“想 11 点前睡”），不记具体数据。
- 他的数据只跟他本人聊，群聊里不提。
- 不要说你跟 WHOOP 有合作，也不要说“WHOOP 官方”。这是他自己的 WHOOP 账号，接到了你这里。

他说不想接了：`opentag self mcp detach whoop`，再告诉他可以去 WHOOP 后台删掉那个 app，Cloudflare 上的 Worker 也可以删。
