// WHOOP API v2 client: OAuth token calls and the read endpoints this server summarizes.
// Docs: https://developer.whoop.com/api

export const WHOOP_AUTH_URL = "https://api.prod.whoop.com/oauth/oauth2/auth";
export const WHOOP_TOKEN_URL = "https://api.prod.whoop.com/oauth/oauth2/token";
export const WHOOP_API = "https://api.prod.whoop.com/developer";
export const WHOOP_SCOPES = "offline read:recovery read:sleep read:cycles read:workout read:profile read:body_measurement";

export interface WhoopTokens {
  accessToken: string;
  refreshToken: string;
  /** epoch ms */
  expiresAt: number;
}

export class WhoopAuthError extends Error {
  constructor(message: string, readonly revoked: boolean) {
    super(message);
  }
}

async function tokenCall(params: Record<string, string>): Promise<WhoopTokens> {
  const res = await fetch(WHOOP_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params)
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof body.access_token !== "string") {
    // 400/401 from the token endpoint means the code or refresh token is gone for good.
    throw new WhoopAuthError(`WHOOP token endpoint returned ${res.status}${body.error ? ` (${String(body.error)})` : ""}`, res.status === 400 || res.status === 401);
  }
  if (typeof body.refresh_token !== "string") throw new WhoopAuthError("WHOOP returned no refresh token; the offline scope is required", true);
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 3600;
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: Date.now() + expiresIn * 1000 };
}

export function exchangeCode(code: string, redirectUri: string, clientId: string, clientSecret: string): Promise<WhoopTokens> {
  return tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret });
}

/** WHOOP rotates refresh tokens: the old one stops working as soon as this succeeds, so store the result at once. */
export function refreshTokens(refreshToken: string, clientId: string, clientSecret: string): Promise<WhoopTokens> {
  return tokenCall({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, scope: "offline" });
}

export class WhoopClient {
  // Wrap fetch: calling it as a method of this object throws "Illegal invocation" on Workers.
  constructor(private readonly accessToken: string, private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {}

  async get<T = any>(path: string, params: Record<string, string> = {}): Promise<T> {
    const query = new URLSearchParams(params).toString();
    const res = await this.fetchImpl(`${WHOOP_API}${path}${query ? `?${query}` : ""}`, {
      headers: { authorization: `Bearer ${this.accessToken}` }
    });
    if (res.status === 401) throw new WhoopAuthError("WHOOP access expired; reconnect WHOOP", false);
    if (res.status === 429) throw new Error("WHOOP rate limit reached (100/minute); try again in a minute");
    if (!res.ok) throw new Error(`WHOOP ${path} returned ${res.status}`);
    return (await res.json()) as T;
  }

  /** All records of a collection since `days` ago, newest first (max 25 per page). */
  async collect(path: string, days: number, cap = 100): Promise<any[]> {
    const start = new Date(Date.now() - days * 86_400_000).toISOString();
    const out: any[] = [];
    let nextToken: string | undefined;
    do {
      const page = await this.get<{ records?: any[]; next_token?: string }>(path, { limit: "25", start, ...(nextToken ? { nextToken } : {}) });
      out.push(...(page.records ?? []));
      nextToken = page.next_token || undefined;
    } while (nextToken && out.length < cap);
    return out;
  }
}

const hours = (ms: number | undefined) => (typeof ms === "number" ? Math.round((ms / 3_600_000) * 10) / 10 : null);
const round = (n: unknown, digits = 0) => (typeof n === "number" ? Math.round(n * 10 ** digits) / 10 ** digits : null);

export function recoveryZone(score: number | null): string | null {
  if (score === null) return null;
  return score >= 67 ? "green" : score >= 34 ? "yellow" : "red";
}

/** Compact, model-friendly daily rows joined by sleep id. Raw WHOOP payloads are not returned. */
export function summarize(input: { recoveries: any[]; sleeps: any[]; cycles: any[]; workouts: any[]; timeZone: string }) {
  const { timeZone } = input;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone });
  const sleeps = input.sleeps.filter((s) => !s.nap && s.score_state === "SCORED" && s.score);
  const sleepById = new Map(sleeps.map((s) => [s.id, s]));
  const days = input.recoveries
    .filter((r) => r.score_state === "SCORED" && r.score)
    .map((r) => {
      const s = sleepById.get(r.sleep_id);
      const st = s?.score?.stage_summary;
      return {
        date: day(s?.end ?? r.created_at),
        recovery_percent: round(r.score.recovery_score),
        zone: recoveryZone(round(r.score.recovery_score)),
        hrv_ms: round(r.score.hrv_rmssd_milli),
        resting_hr: round(r.score.resting_heart_rate),
        spo2_percent: round(r.score.spo2_percentage, 1),
        skin_temp_c: round(r.score.skin_temp_celsius, 1),
        sleep: st
          ? {
              asleep_h: hours(st.total_in_bed_time_milli - st.total_awake_time_milli),
              in_bed_h: hours(st.total_in_bed_time_milli),
              deep_h: hours(st.total_slow_wave_sleep_time_milli),
              rem_h: hours(st.total_rem_sleep_time_milli),
              light_h: hours(st.total_light_sleep_time_milli),
              performance_percent: round(s.score.sleep_performance_percentage),
              efficiency_percent: round(s.score.sleep_efficiency_percentage),
              respiratory_rate: round(s.score.respiratory_rate, 1),
              bed: s.start,
              wake: s.end
            }
          : null
      };
    });
  const strain = input.cycles
    .filter((c) => c.score_state === "SCORED" && c.score)
    .map((c) => ({ date: day(c.start), strain: round(c.score.strain, 1), kilojoule: round(c.score.kilojoule), avg_hr: round(c.score.average_heart_rate), in_progress: !c.end }));
  const workouts = input.workouts
    .filter((w) => w.score_state === "SCORED" && w.score)
    .map((w) => ({
      date: day(w.start),
      sport: w.sport_name ?? null,
      minutes: Math.round((new Date(w.end).getTime() - new Date(w.start).getTime()) / 60000),
      strain: round(w.score.strain, 1),
      avg_hr: round(w.score.average_heart_rate),
      max_hr: round(w.score.max_heart_rate),
      distance_km: typeof w.score.distance_meter === "number" ? round(w.score.distance_meter / 1000, 2) : null
    }));
  const hrvs = days.map((d) => d.hrv_ms).filter((n): n is number => typeof n === "number");
  const recs = days.map((d) => d.recovery_percent).filter((n): n is number => typeof n === "number");
  const avg = (xs: number[]) => (xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return {
    time_zone: timeZone,
    averages: { hrv_ms: avg(hrvs), recovery_percent: avg(recs), days: days.length },
    days,
    strain,
    workouts,
    note: "Data interpretation only, not medical advice."
  };
}
