import { extraFields, saveExtras, standings, personal, leaderboard } from "./rankings";
import { MIN_GROUP } from "../src/shared/rankings.ts";
// Cloudflare Worker: the landing page (static assets) and the anonymous comparison API.
//   POST /api/v1/share  → upserts one person's yearly totals, answers with their percentiles
//   GET  /api/v1/global?year=2026 → aggregates across everyone (only once enough people shared)
//
//   PUT/DELETE /api/v1/recaps/:uuid → separately authorized public pages under /r/:uuid
//
// Ranking writes and deletes require the installation credential. Store its
// per-year HMAC only. Public recaps have a separate, independent edit key.
import { readRecap, writeRecap } from "./recaps";
import { recapId, UUID } from "../src/shared/recap.ts";
import { AGENT_IDS, ARCHETYPE_IDS, round3 } from "../src/shared/known.ts";

export interface Env {
  DB: D1Database;
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** Secret pepper for anonymous comparison ids. */
  SALT?: string;
  /** optional Workers Rate Limiting binding */
  LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

export const MIN_PEOPLE = MIN_GROUP;
/** a country gets its own ranking (and shows up in global numbers) only with at least this many people */
export const MIN_COUNTRY = MIN_GROUP;
const country = (req: Request) => {
  const c = (req as Request & { cf?: { country?: unknown } }).cf?.country;
  // XX unknown, T1 Tor, EU/AP/A1/A2 non-country codes
  return typeof c === "string" && /^[A-Z]{2}$/.test(c) && !["XX", "T1", "EU", "AP", "A1", "A2", "O1"].includes(c) ? c : null;
};
const MAX_BODY = 16 * 1024;
const AGENTS = new Set(AGENT_IDS);
const ARCHETYPES = new Set(ARCHETYPE_IDS);
const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...extra },
  });

const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(0, v), max) : 0);
const int = (v: unknown, max: number) => Math.round(num(v, max));
const hex64 = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{64}$/.test(v) ? v : null);
const ENC = new TextEncoder();
let cachedSecret = "";
let cachedKey: Promise<CryptoKey> | null = null;
function hmacKey(secret: string) {
  if (secret !== cachedSecret || !cachedKey) {
    cachedSecret = secret;
    cachedKey = crypto.subtle.importKey("raw", ENC.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  }
  return cachedKey;
}
async function hmac(secret: string, message: string) {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), ENC.encode(message));
  const bytes = new Uint8Array(sig);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  return hex;
}

/** Validates and normalizes a submission. Unknown fields are dropped. */
export function clean(body: any) {
  const year = body?.year;
  if (typeof year !== "number" || !Number.isInteger(year) || year < 2024 || year > new Date().getUTCFullYear() + 1) return null;
  const id = hex64(body.id);
  if (!id || !Number.isFinite(body.tokens) || body.tokens < 0 || !Number.isFinite(body.prompts) || body.prompts < 0) return null;
  const agents = new Map<string, number>();
  for (const a of Array.isArray(body.agents) ? body.agents.slice(0, AGENTS.size) : []) {
    if (AGENTS.has(a?.id) && !agents.has(a.id)) agents.set(a.id, round3(int(a.tokens, 1e13)));
  }
  return {
    id, year,
    tokens: round3(int(body.tokens, 1e13)),
    cost: round3(num(body.cost, 1e7)),
    prompts: round3(int(body.prompts, 1e7)),
    active_days: int(body.activeDays, 366),
    streak: int(body.streak, 366),
    lines: round3(int(body.lines, 1e10)),
    archetype: ARCHETYPES.has(body.archetype) ? body.archetype as string : null,
    agents,
    extras: extraFields(body, int(body.activeDays, 366), int(body.prompts, 1e7), int(body.tokens, 1e13)),
  };
}

const UPSERT = `INSERT INTO results (id, year, country, tokens, cost, prompts, active_days, streak, lines, archetype)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
  ON CONFLICT(id) DO UPDATE SET country=excluded.country, tokens=excluded.tokens, cost=excluded.cost,
    prompts=excluded.prompts, active_days=excluded.active_days, streak=excluded.streak,
    lines=excluded.lines, archetype=excluded.archetype`;

async function checkRateLimit(req: Request, env: Env): Promise<Response | null> {
  if (!env.LIMITER || !env.SALT) return null;
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const { success } = await env.LIMITER.limit({ key: await hmac(env.SALT, `rl:${req.method === "GET" ? "browse" : "write"}:${ip}`) });
  return success ? null : json({ error: "slow down" }, 429, { "retry-after": "60" });
}

async function readJsonBody(req: Request, maxBytes: number): Promise<{ body: any } | { error: Response }> {
  const ct = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (ct !== "application/json") return { error: json({ error: "content-type" }, 415) };
  const len = Number(req.headers.get("content-length"));
  if (Number.isFinite(len) && len > maxBytes) return { error: json({ error: "too large" }, 413) };
  // Stream-read with a strict byte cap so chunked bodies or multi-byte UTF-8 cannot bypass maxBytes.
  let text = "";
  if (req.body) {
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { error: json({ error: "too large" }, 413) };
        }
        text += decoder.decode(value, { stream: true });
      }
    } finally {
      reader.releaseLock();
    }
    text += decoder.decode();
  } else {
    text = await req.text();
    if (ENC.encode(text).byteLength > maxBytes) return { error: json({ error: "too large" }, 413) };
  }
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { error: json({ error: "bad json" }, 400) };
  }
}

async function share(req: Request, env: Env) {
  if (!env.SALT) return json({ error: "not configured" }, 503);
  const limited = await checkRateLimit(req, env);
  if (limited) return limited;
  const parsed = await readJsonBody(req, MAX_BODY);
  if ("error" in parsed) return parsed.error;
  const r = clean(parsed.body);
  if (!r) return json({ error: "invalid" }, 400);

  const id = await hmac(env.SALT, `id:${r.year}:${r.id}`);
  const where = country(req);
  // One transaction. Partial failures cannot pair a new total with old agent rows.
  const statements = [
    env.DB.prepare(UPSERT).bind(id, r.year, where, r.tokens, r.cost, r.prompts, r.active_days, r.streak, r.lines, r.archetype),
    saveExtras(env.DB,id,r.agents.size,r.extras),
    env.DB.prepare("DELETE FROM ranking_links WHERE rid=(SELECT rid FROM results WHERE id=?1)").bind(id),
    env.DB.prepare("DELETE FROM parts WHERE rid = (SELECT rid FROM results WHERE id = ?1)").bind(id),
  ];
  for (const [name, tokens] of r.agents) {
    statements.push(env.DB.prepare("INSERT INTO parts (rid, name, value) SELECT rid, ?2, ?3 FROM results WHERE id = ?1").bind(id, name, tokens));
  }
  const rankAt = statements.length;
  statements.push(standings(env.DB, id));
  if (where) statements.push(standings(env.DB, id, true));
  const res = await env.DB.batch(statements);
  return json(personal(res[rankAt].results![0] as Record<string,number>, res[rankAt+1]?.results?.[0] as Record<string,number>|undefined, where));
}

async function global(url: URL, env: Env) {
  const rawYear = url.searchParams.get("year");
  const year = rawYear === null ? new Date().getUTCFullYear() : Number(rawYear);
  if (!Number.isInteger(year) || year < 2024 || year > new Date().getUTCFullYear() + 1) return json({ error: "invalid year" }, 400);
  const [totalsRes, agentsRes, titlesRes, countriesRes] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS people, SUM(tokens) AS tokens, SUM(prompts) AS prompts, SUM(lines) AS lines FROM results WHERE year = ?1").bind(year),
    env.DB.prepare(
      "SELECT p.name AS id, COUNT(*) AS people, SUM(p.value) AS tokens FROM parts p JOIN results r ON r.rid = p.rid WHERE r.year = ?1 GROUP BY p.name HAVING COUNT(*) >= ?2 ORDER BY people DESC LIMIT 20",
    ).bind(year, MIN_PEOPLE),
    env.DB.prepare("SELECT archetype AS id, COUNT(*) AS people FROM results WHERE year = ?1 AND archetype IS NOT NULL GROUP BY archetype HAVING COUNT(*) >= ?2 ORDER BY people DESC").bind(year, MIN_PEOPLE),
    env.DB.prepare(
      "SELECT country AS id, COUNT(*) AS people, SUM(tokens) AS tokens FROM results WHERE year = ?1 AND country IS NOT NULL GROUP BY country HAVING COUNT(*) >= ?2 ORDER BY tokens DESC LIMIT 50",
    ).bind(year, MIN_COUNTRY),
  ]);
  const totals = totalsRes.results?.[0] as any;
  const cacheHeaders = { "cache-control": "public, max-age=300, stale-while-revalidate=60", "access-control-allow-origin": "*" };
  if (!totals || totals.people < MIN_PEOPLE) return json({ year, early: true }, 200, cacheHeaders);
  const groups = (rows: D1Result) => (rows.results ?? []).map(({ id, people, tokens }) => ({
    id, people: round3(Number(people)), ...(typeof tokens === "number" && { tokens: round3(tokens) }),
  }));
  return json({
    year, people: round3(totals.people), tokens: round3(totals.tokens), prompts: round3(totals.prompts), lines: round3(totals.lines),
    agents: groups(agentsRes), titles: groups(titlesRes), countries: groups(countriesRes),
  }, 200, cacheHeaders);
}

/** `npx yearin.ai --forget`: only removes the matching installation and year. */
async function forget(req: Request, env: Env) {
  if (!env.SALT) return json({ error: "not configured" }, 503);
  const limited = await checkRateLimit(req, env);
  if (limited) return limited;
  const parsed = await readJsonBody(req, 2048);
  if ("error" in parsed) return parsed.error;
  const body = parsed.body;
  const id = hex64(body?.id);
  const year = body?.year;
  if (!id || !Number.isInteger(year) || year < 2024 || year > new Date().getUTCFullYear() + 1) return json({ error: "invalid" }, 400);
  const hid = await hmac(env.SALT, `id:${year}:${id}`);
  // The foreign key removes agent counts in the same statement.
  const deleted = await env.DB.prepare("DELETE FROM results WHERE id = ?1 AND year = ?2 RETURNING rid").bind(hid, year).first();
  return json({ deleted: deleted ? 1 : 0 });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const page = /^\/r\/([^/]+)(\/og\.png)?$/.exec(url.pathname);
    const endpoint = /^\/api\/v1\/recaps\/([^/]+)$/.exec(url.pathname);
    if (page || endpoint) {
      const uuid = (page || endpoint)![1];
      if (!UUID.test(uuid)) return json({ error: "not found" }, 404);
      try {
        if (page) {
          if (!["GET", "HEAD"].includes(req.method)) return json({ error: "method" }, 405);
          return await readRecap(req, env, uuid, !!page[2]);
        }
        if (!["PUT", "DELETE"].includes(req.method)) return json({ error: "method" }, 405);
        if (!env.SALT) return json({ error: "not configured" }, 503);
        const limited = await checkRateLimit(req, env);
        if (limited) return limited;
        const key = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization") || "")?.[1];
        if (!key) return json({ error: "missing edit key" }, 401);
        const owner = await hmac(env.SALT, `recap:${uuid}:${key}`);
        const parsed = req.method === "PUT" ? await readJsonBody(req, 64 * 1024) : { body: null };
        if ("error" in parsed) return parsed.error;
        const canCreate = req.method === "PUT" && await recapId(key) === uuid;
        const credential = hex64(req.headers.get("x-yearin-ranking"));
        const ranking = credential && req.method === "PUT" ? await hmac(env.SALT, `id:${parsed.body?.year}:${credential}`) : null;
        return await writeRecap(req, env, uuid, owner, canCreate, parsed.body, ranking);
      } catch {
        return json({ error: "unavailable" }, 503);
      }
    }
    if (url.pathname === "/api/v1/share") {
      if (req.method !== "POST" && req.method !== "DELETE") return json({ error: "method" }, 405, { allow: "POST, DELETE" });
      try {
        return await (req.method === "DELETE" ? forget(req, env) : share(req, env));
      } catch {
        return json({ error: "unavailable" }, 503);
      }
    }
    if (url.pathname === "/api/v1/global" || url.pathname === "/api/v1/rankings") {
      if (req.method !== "GET") return json({ error: "method" }, 405, { allow: "GET" });
      try {
        if (url.pathname.endsWith("/rankings")) {
          const limited = await checkRateLimit(req, env);
          return limited || await leaderboard(url, env);
        }
        return await global(url, env);
      } catch {
        return json({ error: "unavailable" }, 503);
      }
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    return env.ASSETS.fetch(req);
  },
};
