// Self-hosted WHOOP MCP server on Cloudflare Workers.
//
// It is an OAuth authorization server for MCP clients (dynamic client registration + PKCE, via
// @cloudflare/workers-oauth-provider) whose sign-in is WHOOP itself: /authorize shows a consent page,
// then sends the person to WHOOP; WHOOP's callback finishes the MCP client's authorization. The WHOOP
// tokens live encrypted in the grant's props and are rotated whenever the MCP client refreshes.

import { OAuthProvider, OAuthError, GrantType, authorizationErrorRedirect, AuthorizationError } from "@cloudflare/workers-oauth-provider";
import type { OAuthHelpers, ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { WHOOP_AUTH_URL, WHOOP_SCOPES, WhoopAuthError, WhoopClient, exchangeCode, refreshTokens, summarize, type WhoopTokens } from "./whoop.js";

export interface Env {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  WHOOP_CLIENT_ID: string;
  WHOOP_CLIENT_SECRET: string;
  /** Optional: only this WHOOP user id may connect. Unset = anyone with a WHOOP account. */
  ALLOWED_WHOOP_USER_ID?: string;
  /** IANA zone used to cut days, default Asia/Shanghai. */
  TIME_ZONE?: string;
}

interface Props extends WhoopTokens {
  whoopUserId: string;
  firstName?: string;
}

const MCP_PATH = "/mcp";
const CALLBACK_PATH = "/callback";
const OWNER_KEY = "owner:whoop_user_id";
/** Shorter than WHOOP's one-hour access token, so the client refreshes (and we rotate WHOOP's) first. */
const ACCESS_TOKEN_TTL = 45 * 60;

// ---------- MCP tools ----------

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] };
}

function buildServer(props: Props, env: Env): McpServer {
  const server = new McpServer({ name: "whoop", version: "0.1.0" });
  const whoop = new WhoopClient(props.accessToken);
  const timeZone = env.TIME_ZONE || "Asia/Shanghai";
  const run = (action: () => Promise<unknown>) =>
    action().then(text).catch((error: unknown) => ({
      isError: true,
      content: [{ type: "text" as const, text: error instanceof WhoopAuthError ? "WHOOP access expired or was revoked. Ask the owner to reconnect WHOOP." : error instanceof Error ? error.message : "Unknown error" }]
    }));

  server.registerTool(
    "whoop_today",
    {
      description:
        "The owner's latest WHOOP state: last night's sleep, today's recovery (percent, green/yellow/red zone), HRV and resting heart rate, today's strain so far, compared with their 7-day averages. Call this for 'how did I sleep', 'how recovered am I', 'should I train hard today'. Interpret in plain words; never diagnose.",
      inputSchema: z.object({})
    },
    () =>
      run(async () => {
        const [recoveries, sleeps, cycles, workouts] = await Promise.all([
          whoop.collect("/v2/recovery", 7),
          whoop.collect("/v2/activity/sleep", 7),
          whoop.collect("/v2/cycle", 2),
          whoop.collect("/v2/activity/workout", 2)
        ]);
        const all = summarize({ recoveries, sleeps, cycles, workouts, timeZone });
        return { today: all.days[0] ?? null, today_strain: all.strain[0] ?? null, recent_workouts: all.workouts, seven_day_averages: all.averages, time_zone: timeZone, note: all.note };
      })
  );

  server.registerTool(
    "whoop_summary",
    {
      description:
        "Day-by-day WHOOP data for the last N days (1-30): recovery, HRV, resting heart rate, SpO2, skin temperature, sleep stages and performance, daily strain, and workouts. Use for trends and weekly reviews.",
      inputSchema: z.object({ days: z.number().int().min(1).max(30).default(7).describe("How many days back, 1-30") })
    },
    ({ days }) =>
      run(async () => {
        const [recoveries, sleeps, cycles, workouts] = await Promise.all([
          whoop.collect("/v2/recovery", days),
          whoop.collect("/v2/activity/sleep", days),
          whoop.collect("/v2/cycle", days),
          whoop.collect("/v2/activity/workout", days)
        ]);
        return summarize({ recoveries, sleeps, cycles, workouts, timeZone });
      })
  );

  server.registerTool(
    "whoop_profile",
    {
      description: "The owner's WHOOP profile basics and body measurements (height, weight, max heart rate).",
      inputSchema: z.object({})
    },
    () =>
      run(async () => {
        const [profile, body] = await Promise.all([whoop.get("/v2/user/profile/basic"), whoop.get("/v2/user/measurement/body").catch(() => null)]);
        return { first_name: profile.first_name ?? null, body };
      })
  );

  return server;
}

const mcpHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props?: Props }): Promise<Response> {
    const props = ctx.props;
    if (!props?.accessToken) return Response.json({ error: "invalid_token" }, { status: 401 });
    const handler = createMcpHandler(() => buildServer(props, env), { responseMode: "json" });
    return handler.fetch(request);
  }
};

// ---------- Pages: home, consent, WHOOP redirect and callback ----------

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string, status = 200, headers?: Headers): Response {
  const h = headers ?? new Headers();
  h.set("content-type", "text/html; charset=utf-8");
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title>
<style>body{font-family:system-ui,-apple-system,"PingFang SC",sans-serif;max-width:460px;margin:48px auto;padding:0 20px;color:#111;line-height:1.6}h1{font-size:22px}
.box{border:1px solid #ddd;border-radius:12px;padding:16px;margin:16px 0}button{font-size:16px;padding:10px 18px;border-radius:10px;border:1px solid #111;background:#111;color:#fff;margin-right:8px}
button.ghost{background:#fff;color:#111}small{color:#666}code{background:#f4f4f4;padding:1px 4px;border-radius:4px}</style></head><body>${body}</body></html>`;
  return new Response(html, { status, headers: h });
}

function consentPage(d: ConsentDescription, handle: string): string {
  return `<h1>连接你的 WHOOP</h1>
<div class="box"><p><strong>${escape(d.clientName || "一个应用")}</strong> 想读取你的 WHOOP 数据：恢复、HRV、睡眠、strain、运动、基本资料和身体数据。只读，不会改你的 WHOOP。</p>
<p><small>授权结果会发到 <strong>${escape(d.redirectHost)}</strong>${d.clientDomain ? `（${escape(d.clientDomain)}）` : "，这个应用的名字是它自己报的，没有验证"}。如果你没有刚刚发起连接，请点「不要」。</small></p>
${d.redirectIsLoopback ? "<p><strong>授权会发到你电脑上的一个程序。</strong>只在你刚从这台电脑发起连接时才继续。</p>" : ""}</div>
<form method="post"><input type="hidden" name="handle" value="${escape(handle)}">
<button name="decision" value="approve">去 WHOOP 授权</button><button class="ghost" name="decision" value="deny">不要</button></form>
<p><small>在微信里打不开 WHOOP 登录页的话，点右上角「…」，选「在浏览器打开」。</small></p>`;
}

async function sha256url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function homePage(origin: string, env: Env): Promise<string> {
  const secretsOk = Boolean(env.WHOOP_CLIENT_ID && env.WHOOP_CLIENT_SECRET);
  const owner = env.ALLOWED_WHOOP_USER_ID || (await env.OAUTH_KV.get(OWNER_KEY));
  const mark = (done: boolean) => (done ? "✅" : "⬜️");
  return `<h1>你的 WHOOP MCP</h1>
<div class="box"><p>${mark(secretsOk)} <strong>1. 填好 WHOOP 的 Client ID 和 Secret</strong>${secretsOk ? "" : "<br><small>还没填。到 Cloudflare 后台 → 这个 Worker → 设置 → 变量和机密，加 <code>WHOOP_CLIENT_ID</code> 和 <code>WHOOP_CLIENT_SECRET</code>。</small>"}</p>
<p>⬜️ <strong>2. 在 WHOOP 开发者后台加回调地址</strong><br><small>打开你的 app → Edit → Redirect URLs → Add，填下面这行，保存：</small><br><code>${escape(origin)}${CALLBACK_PATH}</code></p>
<p>${mark(Boolean(owner))} <strong>3. 让小塔连上</strong><br><small>在微信里把下面这个地址发给小塔，说「帮我连这个 WHOOP MCP」，再点它发来的授权链接：</small><br><code>${escape(origin)}${MCP_PATH}</code></p></div>
<p><small>${owner ? "已经有 WHOOP 账号连上了，以后只有这个账号能连。" : "第一个连上的 WHOOP 账号会成为主人，之后别人连不上。"}这个地址不用保密，但不要把 Client Secret 发给任何人。</small></p>
<p><small>小塔解读的是数据，不是医疗建议。</small></p>`;
}

const appHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const oauth = env.OAUTH_PROVIDER;
    try {
      if (url.pathname === "/authorize" && !(env.WHOOP_CLIENT_ID && env.WHOOP_CLIENT_SECRET)) {
        return page("还没配置好", `<h1>还没配置好</h1><p>这个 WHOOP MCP 还没填 Client ID 和 Secret。打开 <a href="${escape(url.origin)}/">${escape(url.origin)}</a> 看看还差哪一步。</p>`, 503);
      }

      if (url.pathname === "/authorize" && request.method === "GET") {
        const authRequest = await oauth.parseAuthRequest(request);
        const details = await oauth.describeConsent(authRequest);
        const consent = await oauth.beginConsent(authRequest);
        return page("连接 WHOOP", consentPage(details, consent.handle), 200, consent.headers);
      }

      if (url.pathname === "/authorize" && request.method === "POST") {
        const form = await request.formData();
        const handle = String(form.get("handle") ?? "");
        if (form.get("decision") !== "approve") {
          const denied = await oauth.denyConsent(request, handle);
          return new Response(null, { status: 302, headers: denied.headers });
        }
        const approved = await oauth.approveConsent(request, handle);
        const { state, headers } = await oauth.beginUpstream(approved.request, { headers: approved.headers });
        // WHOOP wants its own `state` (at least 8 characters); the provider's state is bound to this browser.
        const whoopUrl = new URL(WHOOP_AUTH_URL);
        whoopUrl.search = new URLSearchParams({ response_type: "code", client_id: env.WHOOP_CLIENT_ID, redirect_uri: `${url.origin}${CALLBACK_PATH}`, scope: WHOOP_SCOPES, state }).toString();
        headers.set("Location", whoopUrl.toString());
        return new Response(null, { status: 302, headers });
      }

      if (url.pathname === CALLBACK_PATH) {
        const { request: original, headers } = await oauth.finishUpstream(request);
        const code = url.searchParams.get("code");
        if (url.searchParams.get("error") || !code) {
          headers.set("Location", authorizationErrorRedirect(original, "access_denied"));
          return new Response(null, { status: 302, headers });
        }
        const tokens = await exchangeCode(code, `${url.origin}${CALLBACK_PATH}`, env.WHOOP_CLIENT_ID, env.WHOOP_CLIENT_SECRET);
        const profile = await new WhoopClient(tokens.accessToken).get<{ user_id: number; first_name?: string }>("/v2/user/profile/basic");
        const whoopUserId = String(profile.user_id);
        // The first WHOOP account that connects becomes the owner; nobody else can connect afterwards.
        // ALLOWED_WHOOP_USER_ID, when set, decides instead.
        let owner = env.ALLOWED_WHOOP_USER_ID || (await env.OAUTH_KV.get(OWNER_KEY));
        if (!owner) {
          await env.OAUTH_KV.put(OWNER_KEY, whoopUserId);
          owner = whoopUserId;
        }
        if (owner !== whoopUserId) {
          return page("不能连接", "<h1>这个 WHOOP 账号不能连接</h1><p>这个服务只给它的主人用。请用自己的 WHOOP 部署一个。</p>", 403);
        }
        const props: Props = { ...tokens, whoopUserId, firstName: profile.first_name };
        const { redirectTo } = await oauth.completeAuthorization({
          request: original,
          userId: `whoop-${whoopUserId}`,
          metadata: { connectedAt: new Date().toISOString() },
          scope: original.scope,
          props
        });
        headers.set("Location", redirectTo);
        return new Response(null, { status: 302, headers });
      }

      if (url.pathname === "/" || url.pathname === "") {
        return page(
          "WHOOP MCP",
          await homePage(url.origin, env)
        );
      }
      return new Response("Not found", { status: 404 });
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return page("连接失败", `<h1>连接失败</h1><p>${escape(error.message)}</p><p>链接可能过期了（10 分钟有效），回到聊天里重新发起连接。</p>`, 400);
      }
      if (error instanceof WhoopAuthError) {
        console.error("whoop auth error", error.message);
        return page("连接失败", `<h1>WHOOP 授权没有完成</h1><p><small>${escape(error.message)}</small></p><p>请回到聊天里重新发起连接。</p>`, 502);
      }
      console.error("unexpected error", error instanceof Error ? `${error.name}: ${error.message}\n${error.stack}` : String(error));
      return page("连接失败", `<h1>出错了</h1><p><small>${escape(error instanceof Error ? `${error.name}: ${error.message}` : "unknown")}</small></p><p>请回到聊天里重新发起连接。</p>`, 500);
    }
  }
};

// ---------- Provider ----------

let provider: OAuthProvider<Env> | undefined;
let providerOrigin: string | undefined;

function getProvider(origin: string): OAuthProvider<Env> {
  if (provider && providerOrigin === origin) return provider;
  provider = new OAuthProvider<Env>({
    apiRoute: MCP_PATH,
    apiHandler: mcpHandler as any,
    defaultHandler: appHandler as any,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/token",
    clientRegistrationEndpoint: "/register",
    accessTokenTTL: ACCESS_TOKEN_TTL,
    scopesSupported: ["whoop:read"],
    resourceMetadata: {
      resource: `${origin}${MCP_PATH}`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      resource_name: "WHOOP"
    },
    tokenExchangeCallback: async ({ grantType, props, env }) => {
      if (grantType !== GrantType.REFRESH_TOKEN) return;
      const current = props as Props;
      try {
        const fresh = await refreshTokens(current.refreshToken, env.WHOOP_CLIENT_ID, env.WHOOP_CLIENT_SECRET);
        return { newProps: { ...current, ...fresh }, accessTokenTTL: ACCESS_TOKEN_TTL };
      } catch (error) {
        if (error instanceof WhoopAuthError && error.revoked) throw new OAuthError("invalid_grant", { description: "WHOOP access was revoked; connect again" });
        throw new OAuthError("temporarily_unavailable", { description: "WHOOP is unavailable", statusCode: 503 });
      }
    }
  });
  providerOrigin = origin;
  return provider;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return getProvider(new URL(request.url).origin).fetch(request, env, ctx);
  }
} satisfies ExportedHandler<Env>;
