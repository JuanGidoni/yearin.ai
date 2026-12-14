// Cloudflare Worker: the landing page (static assets) and the anonymous comparison API.
//   POST /api/v1/share  → upserts one person's yearly totals, answers with their percentiles
//   GET  /api/v1/global?year=2026 → aggregates across everyone (only once enough people shared)
//
//   PUT/DELETE /api/v1/recaps/:uuid → separately authorized public pages under /r/:uuid
//
// Privacy of the comparison API:
//   · stored: rounded totals and percentages the CLI chose to send, plus the country Cloudflare derives from the
//     connection (two letters). Never IPs, user agents or exact times
//   · the person's two ids arrive already hashed and are hashed again here with a secret (SALT), so a leaked
//     database can't be matched against anything
//   · no endpoint returns rows; percentiles are rounded and only given once MIN_PEOPLE have shared
//   · every value is validated, clamped and bound as a parameter; column names come from constants only
//   · per-IP rate limit (the IP is only hashed in memory to key the limiter, never stored or logged)

import { readRecap, writeRecap } from "./recaps";
import { UUID } from "../src/shared/recap.ts";
import { AGENT_IDS, ARCHETYPE_IDS, LANGUAGES, MODEL_RX, TOOL_FAMILIES } from "../src/shared/known.ts";

export interface Env {
  DB: D1Database;
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** Secret pepper for anonymous comparison ids. */
  SALT?: string;
  /** optional Workers Rate Limiting binding */
  LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

export const MIN_PEOPLE = 30;
/** a country gets its own ranking (and shows up in global numbers) only with at least this many people */
export const MIN_COUNTRY = 30;
const country = (req: Request) => {
  const c = (req as any).cf?.country;
  // XX unknown, T1 Tor, EU/AP/A1/A2 non-country codes
  return typeof c === "string" && /^[A-Z]{2}$/.test(c) && !["XX", "T1", "EU", "AP", "A1", "A2", "O1"].includes(c) ? c : null;
};
const MAX_BODY = 16 * 1024;
const AGENTS = new Set(AGENT_IDS);
const ARCHETYPES = new Set(ARCHETYPE_IDS);
const TOOLS = new Set(TOOL_FAMILIES);
const LANGS = new Set(LANGUAGES);
/** ranked metrics: [column, payload field] */
const METRICS = [
  ["tokens", "tokens"],
  ["cost", "cost"],
  ["prompts", "prompts"],
  ["active_days", "activeDays"],
  ["streak", "streak"],
  ["lines", "lines"],
] as const;
const KIND = { agent: 1, model: 2, tool: 3, language: 4 } as const;

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...extra },
  });

const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(0, v), max) : 0);
const int = (v: unknown, max: number) => Math.round(num(v, max));
const hex64 = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{64}$/.test(v) ? v : null);
const name = (v: unknown) => (typeof v === "string" && /^[\w.:\-/+ #]{1,48}$/.test(v) ? v : null);
const pcts = (v: unknown, n: number) => {
  const a = Array.isArray(v) ? v.slice(0, n).map((x) => int(x, 100)) : [];
  return a.length === n ? JSON.stringify(a) : null;
};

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
  const year = int(body?.year, 3000);
  if (year < 2024 || year > new Date().getUTCFullYear() + 1) return null;
  const id = hex64(body?.id);
  if (!id) return null;
  const parts: [number, string, number][] = [];
  const add = (kind: number, list: unknown, ok: (n: string) => boolean, field: string, max: number) => {
    for (const x of (Array.isArray(list) ? list : []).slice(0, 10)) {
      const n = name((x as any)?.id);
      if (n && ok(n) && !parts.some((p) => p[0] === kind && p[1] === n)) parts.push([kind, n, num((x as any)?.[field], max)]);
    }
  };
  add(KIND.agent, body.agents, (n) => AGENTS.has(n), "tokens", 1e13);
  add(KIND.model, body.models, (n) => n === "other" || MODEL_RX.test(n), "tokens", 1e13);
  add(KIND.tool, body.tools, (n) => TOOLS.has(n), "share", 100);
  add(KIND.language, body.languages, (n) => LANGS.has(n), "share", 100);
  return {
    id,
    anchor: hex64(body?.anchor),
    year,
    version: name(body?.version)?.slice(0, 16) ?? null,
    tokens: int(body.tokens, 1e13),
    cost: Math.round(num(body.cost, 1e7) * 100) / 100,
    prompts: int(body.prompts, 1e7),
    sessions: int(body.sessions, 1e6),
    active_days: int(body.activeDays, 366),
    streak: int(body.streak, 366),
    lines: int(body.lines, 1e10),
    hours: int(body.hours, 8784),
    peak_hour: Number.isInteger(body.peakHour) && body.peakHour >= 0 && body.peakHour < 24 ? body.peakHour : null,
    avg_session: int(body.avgSessionMin, 1440),
    cache_share: int(body.cacheShare, 100),
    archetype: ARCHETYPES.has(body.archetype) ? (body.archetype as string) : null,
    hour_shares: pcts(body.hourShares, 24),
    weekday_shares: pcts(body.weekdayShares, 7),
    month_shares: pcts(body.monthShares, 12),
    parts,
  };
}

const COLUMNS = ["year", "day", "version", "country", "tokens", "cost", "prompts", "sessions", "active_days", "streak", "lines", "hours", "peak_hour", "avg_session", "cache_share", "archetype", "hour_shares", "weekday_shares", "month_shares"] as const;

const RANK_SQL = `SELECT COUNT(*) AS n, ${METRICS.map(([col], i) => `SUM(CASE WHEN ${col} < ?${i + 2} THEN 1.0 WHEN ${col} = ?${i + 2} THEN 0.5 ELSE 0 END) AS ${col}`).join(", ")} FROM results WHERE year = ?1`;

async function checkRateLimit(req: Request, env: Env): Promise<Response | null> {
  if (!env.LIMITER || !env.SALT) return null;
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const { success } = await env.LIMITER.limit({ key: await hmac(env.SALT, `rl:${ip}`) });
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
    const chunks: Uint8Array[] = [];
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
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    text = new TextDecoder().decode(merged);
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

  const [id, anchor] = await Promise.all([hmac(env.SALT, `id:${r.year}:${r.id}`), r.anchor ? hmac(env.SALT, `anchor:${r.year}:${r.anchor}`) : Promise.resolve(null)]);
  const day = new Date().toISOString().slice(0, 10); // coarse on purpose
  const where = country(req);
  const row: Record<(typeof COLUMNS)[number], unknown> = { ...r, day, country: where };

  // same person: by id, or by their immutable early history if they lost their id (single round-trip)
  const found = anchor
    ? await env.DB.prepare("SELECT rid FROM results WHERE id = ?1 UNION ALL SELECT rid FROM results WHERE anchor = ?2 AND year = ?3 LIMIT 1")
        .bind(id, anchor, r.year)
        .first<{ rid: number }>()
    : await env.DB.prepare("SELECT rid FROM results WHERE id = ?1").bind(id).first<{ rid: number }>();
  let rid: number;
  const setCols = COLUMNS.map((c, i) => `${c} = ?${i + 3}`).join(", ");
  if (found) {
    rid = found.rid;
    await env.DB.prepare(`UPDATE results SET id = ?1, anchor = COALESCE(?2, anchor), ${setCols} WHERE rid = ?${COLUMNS.length + 3}`)
      .bind(id, anchor, ...COLUMNS.map((c) => row[c]), rid)
      .run();
  } else {
    // ON CONFLICT(id) handles concurrent submissions with the same install id without throwing a UNIQUE error.
    const ins = await env.DB.prepare(
      `INSERT INTO results (id, anchor, ${COLUMNS.join(", ")}) VALUES (?1, ?2, ${COLUMNS.map((_, i) => `?${i + 3}`).join(", ")}) ON CONFLICT(id) DO UPDATE SET anchor = COALESCE(excluded.anchor, results.anchor), ${COLUMNS.map((c) => `${c} = excluded.${c}`).join(", ")} RETURNING rid`,
    )
      .bind(id, anchor, ...COLUMNS.map((c) => row[c]))
      .first<{ rid: number }>();
    rid = ins!.rid;
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM parts WHERE rid = ?1").bind(rid),
    ...r.parts.map(([kind, n, value]) => env.DB.prepare("INSERT INTO parts (rid, kind, name, value) VALUES (?1, ?2, ?3, ?4)").bind(rid, kind, n, value)),
  ]);

  // where they stand: all 6 global metrics in one scan + optional country rank in a single D1 batch
  const rankBatch = [env.DB.prepare(RANK_SQL).bind(r.year, ...METRICS.map(([col]) => (r as any)[col]))];
  if (where) rankBatch.push(env.DB.prepare(`SELECT COUNT(*) AS n, SUM(CASE WHEN tokens < ?3 THEN 1.0 WHEN tokens = ?3 THEN 0.5 ELSE 0 END) AS b FROM results WHERE year = ?1 AND country = ?2`).bind(r.year, where, r.tokens));
  const res = await env.DB.batch(rankBatch);
  const rankRow = (res[0].results?.[0] as Record<string, number> | undefined) || {};
  const total = Number(rankRow.n) || 0;
  // the same for their country, when the country has enough people
  let local: Record<string, unknown> = {};
  if (where) {
    const c = res[1]?.results?.[0] as { n: number; b: number } | undefined;
    const n = Number(c?.n) || 0;
    local = n >= MIN_COUNTRY ? { country: where, countryTotal: n, countryTokens: Math.round(Math.min(1, Math.max(0, (Number(c!.b) - 0.5) / (n - 1))) * 100) / 100 } : { country: where, countryTotal: n };
  }
  if (total < MIN_PEOPLE) return json({ total, early: true, ...local });
  const out: Record<string, number> = { total };
  // coarser while few people shared, so nobody can walk the curve to recover someone's numbers
  const step = total < 1000 ? 100 : 1000;
  for (const [col, field] of METRICS) {
    const b = Number(rankRow[col]) || 0;
    out[field] = Math.round(Math.min(1, Math.max(0, (b - 0.5) / (total - 1))) * step) / step;
  }
  return json({ ...out, ...local });
}

async function global(url: URL, env: Env) {
  const rawYear = url.searchParams.get("year");
  const year = rawYear === null ? new Date().getUTCFullYear() : Number(rawYear);
  if (!Number.isInteger(year) || year < 2024 || year > new Date().getUTCFullYear() + 1) return json({ error: "invalid year" }, 400);
  const [totalsRes, agentsRes, titlesRes, countriesRes] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS people, SUM(tokens) AS tokens, SUM(prompts) AS prompts, SUM(lines) AS lines FROM results WHERE year = ?1").bind(year),
    env.DB.prepare(
      "SELECT p.name AS id, COUNT(*) AS people, SUM(p.value) AS tokens FROM parts p JOIN results r ON r.rid = p.rid WHERE r.year = ?1 AND p.kind = 1 GROUP BY p.name ORDER BY people DESC LIMIT 20",
    ).bind(year),
    env.DB.prepare("SELECT archetype AS id, COUNT(*) AS people FROM results WHERE year = ?1 AND archetype IS NOT NULL GROUP BY archetype ORDER BY people DESC").bind(year),
    env.DB.prepare(
      "SELECT country AS id, COUNT(*) AS people, SUM(tokens) AS tokens FROM results WHERE year = ?1 AND country IS NOT NULL GROUP BY country HAVING COUNT(*) >= ?2 ORDER BY tokens DESC LIMIT 50",
    ).bind(year, MIN_COUNTRY),
  ]);
  const totals = totalsRes.results?.[0] as any;
  const cacheHeaders = { "cache-control": "public, max-age=300, stale-while-revalidate=60", "access-control-allow-origin": "*" };
  if (!totals || totals.people < MIN_PEOPLE) return json({ year, people: totals?.people ?? 0, early: true }, 200, cacheHeaders);
  return json({ year, ...totals, agents: agentsRes.results, titles: titlesRes.results, countries: countriesRes.results }, 200, cacheHeaders);
}

/** `npx yearin.ai --forget`: removes the entry that matches the person's id or early-history hash. */
async function forget(req: Request, env: Env) {
  if (!env.SALT) return json({ error: "not configured" }, 503);
  const limited = await checkRateLimit(req, env);
  if (limited) return limited;
  const parsed = await readJsonBody(req, 2048);
  if ("error" in parsed) return parsed.error;
  const body = parsed.body;
  const id = hex64(body?.id);
  const anchor = hex64(body?.anchor);
  const year = int(body?.year, 3000);
  if (!id || year < 2024 || year > new Date().getUTCFullYear() + 1) return json({ error: "invalid" }, 400);
  const [hid, hanchor] = await Promise.all([hmac(env.SALT, `id:${year}:${id}`), anchor ? hmac(env.SALT, `anchor:${year}:${anchor}`) : Promise.resolve(null)]);
  const rows = hanchor
    ? await env.DB.prepare("SELECT rid FROM results WHERE id = ?1 OR (anchor = ?2 AND year = ?3)").bind(hid, hanchor, year).all<{ rid: number }>()
    : await env.DB.prepare("SELECT rid FROM results WHERE id = ?1").bind(hid).all<{ rid: number }>();
  const rids = (rows.results || []).map((r) => r.rid);
  if (rids.length)
    await env.DB.batch(rids.flatMap((rid) => [env.DB.prepare("DELETE FROM parts WHERE rid = ?1").bind(rid), env.DB.prepare("DELETE FROM results WHERE rid = ?1").bind(rid)]));
  return json({ deleted: rids.length });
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
        return await writeRecap(req, env, uuid, owner, parsed.body);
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
    if (url.pathname === "/api/v1/global") {
      if (req.method !== "GET") return json({ error: "method" }, 405, { allow: "GET" });
      try {
        return await global(url, env);
      } catch {
        return json({ error: "unavailable" }, 503);
      }
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    return env.ASSETS.fetch(req);
  },
};
