// Optional, anonymous comparison with everyone else. Nothing is sent unless the person says yes (or passes
// --share). What leaves the machine is built here and only here:
//   · no prompts, code, commands, slash commands, file, folder or project names, ever
//   · the server keeps a two-letter country code for rankings, without storing IPs or exact times
//   · numbers rounded to 3 significant digits, distributions as percentages
//   · two hashes to recognize the same person on a re-run without knowing who they are (see `ids`)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { home, writeAtomicJSON } from "./fsutil.ts";
import type { Stats, Global } from "../shared/types.ts";
import { MODEL_RX, TOOL_FAMILIES, LANGUAGES } from "../shared/known.ts";
import { normModel } from "./prices.ts";

declare const YEARIN_AI_API: string;
/** API origin, set at build time (YEARIN_AI_API_URL) or at run time with the same variable. */
export const API = (process.env.YEARIN_AI_API_URL || (typeof YEARIN_AI_API === "string" ? YEARIN_AI_API : "")).replace(/\/+$/, "");

const prefsFile = (name = "yearin.ai") => join(process.env.XDG_CONFIG_HOME || home(".config"), name, "prefs.json");
export interface Prefs {
  id?: string;
  share?: boolean;
  /** last thing sent, to avoid sending the same again: payload hash, time, and what came back */
  last?: { hash: string; at: number; global: Global };
}
export function prefs(): Prefs {
  for (const name of ["yearin.ai", "vibeyear", "vibed"]) {
    try {
      const p: Prefs = JSON.parse(readFileSync(prefsFile(name), "utf8"));
      // Keep --forget working across renames, without carrying consent to a new domain.
      if (name !== "yearin.ai") return { id: p.id, share: false };
      return p;
    } catch (e: any) {
      if (e.code !== "ENOENT") break;
    }
  }
  return {};
}
export function savePrefs(p: Prefs) {
  writeAtomicJSON(prefsFile(), p, true);
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** 3 significant digits: enough for rankings, too coarse to fingerprint someone from a screenshot */
export const round3 = (n: number) => {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const k = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 2));
  return Math.round(n / k) * k;
};
const shares = (xs: number[]) => {
  const sum = xs.reduce((a, b) => a + b, 0);
  return xs.map((x) => (sum ? Math.round((x / sum) * 100) : 0));
};

const DAY = 86400000;
/**
 * Two one-way hashes, both re-keyed by the server with a secret before storage:
 * · `id`: a random UUID that only lives in ~/.config/yearin.ai/prefs.json (not derived from the machine or account)
 * · `anchor`: the ids of the person's first sessions of the year that started over 45 days ago. Agents give every
 *   session a random id that never leaves the machine (a public recap shows dates and counts, never these), and that
 *   history can no longer change, so a re-run that lost its prefs still updates the same entry.
 * The `vibed-id` prefix predates the rename to yearin.ai: changing it would orphan the entries already stored.
 */
export function ids(rawId: string, year: number, sessions: Record<string, { start: number }> = {}) {
  const cutoff = Date.now() - 45 * DAY;
  const early = Object.entries(sessions)
    .filter(([, x]) => x.start < cutoff)
    .sort((a, b) => a[1].start - b[1].start || (a[0] < b[0] ? -1 : 1))
    .slice(0, 10)
    .map(([key]) => key);
  return {
    id: sha(`vibed-id:${rawId}`),
    anchor: early.length >= 3 ? sha(`yearin-anchor:2:${year}:${early.join("\n")}`) : null,
  };
}
export type Ids = ReturnType<typeof ids>;

/** Exactly what is sent. */
export function payload(s: Stats, version: string, who: Ids) {
  const t = s.totals;
  const months = Array(12).fill(0);
  for (const d of s.days) {
    const m = Number(d.date.slice(5, 7)) - 1;
    if (m >= 0 && m < 12) months[m] += d.tokens;
  }
  // only well-known names: a custom tool or internal model name could point at a company or a person
  const top = (xs: { name: string; count: number }[], allowed: string[], n: number) => {
    const known = xs.filter((x) => allowed.includes(x.name));
    const sum = known.reduce((a, x) => a + x.count, 0) || 1;
    return known.slice(0, n).map((x) => ({ id: x.name, share: Math.round((x.count / sum) * 100) }));
  };
  const models = new Map<string, number>();
  for (const m of s.models) {
    const id = normModel(m.id);
    const key = MODEL_RX.test(id) ? id : "other";
    models.set(key, (models.get(key) || 0) + m.tokens);
  }
  return {
    v: 2,
    ...who,
    version,
    year: s.year,
    tokens: round3(t.tokens),
    cost: round3(t.cost),
    prompts: round3(t.prompts),
    sessions: round3(t.sessions),
    activeDays: t.activeDays,
    streak: s.streak.longest,
    lines: round3(t.linesAdded),
    hours: round3(t.activeHours),
    peakHour: s.peakHour,
    avgSessionMin: Math.round(s.avgSessionMin),
    cacheShare: t.tokens ? Math.round((t.cacheRead / t.tokens) * 100) : 0,
    archetype: s.archetype.id,
    agents: s.agents.slice(0, 10).map((a) => ({ id: a.id, tokens: round3(a.tokens) })),
    models: [...models].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, tokens]) => ({ id, tokens: round3(tokens) })),
    tools: top(s.tools, TOOL_FAMILIES, 8),
    languages: top(s.languages, LANGUAGES, 6),
    hourShares: shares(s.hours),
    weekdayShares: shares(s.weekdays),
    monthShares: shares(months),
  };
}
export type Payload = ReturnType<typeof payload>;

/**
 * Sends the payload unless the exact same one went out in the last 12 hours (then the last answer is reused).
 * Returns the person's percentiles, or null when offline or the API is not configured.
 */
export async function compare(body: Payload, p: Prefs): Promise<Global | null> {
  if (!API) return null;
  const { v: _v, ...rest } = body;
  const hash = sha(JSON.stringify(rest));
  if (p.last && p.last.hash === hash && Date.now() - p.last.at < 12 * 3600_000) return p.last.global;
  try {
    const res = await fetch(`${API}/api/v1/share`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const g = (await res.json()) as Global;
    if (typeof g?.total !== "number") return null;
    savePrefs({ ...prefs(), last: { hash, at: Date.now(), global: g } });
    return g;
  } catch {
    return null;
  }
}

export const installId = (p: Prefs) => p.id || randomUUID();

/** Deletes what this person shared for a year (matched by their id or first-sessions hash). */
export async function forget(year: number, idHashes: Ids): Promise<number | null> {
  if (!API) return null;
  try {
    const res = await fetch(`${API}/api/v1/share`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ year, ...idHashes }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { deleted: number }).deleted;
  } catch {
    return null;
  }
}
