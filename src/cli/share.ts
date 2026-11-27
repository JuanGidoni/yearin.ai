// Optional, anonymous comparison with everyone else. Nothing is sent unless the person says yes (or passes
// --share). What leaves the machine is built here and only here:
//   · no prompts, code, commands, slash commands, file, folder or project names, ever
//   · no machine, account or network identifiers; the server stores no IP, no country, no exact time
//   · numbers rounded to 3 significant digits, distributions as percentages
//   · two hashes to recognize the same person on a re-run without knowing who they are (see `ids`)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { home } from "./fsutil.ts";
import type { Stats, Global } from "../shared/types.ts";
import { MODEL_RX, TOOL_FAMILIES, LANGUAGES } from "../shared/known.ts";
import { normModel } from "./prices.ts";

declare const VIBED_API: string;
/** API origin, set at build time (VIBED_API_URL) or at run time with the same variable. */
export const API = (process.env.VIBED_API_URL || (typeof VIBED_API === "string" ? VIBED_API : "")).replace(/\/+$/, "");

const dir = () => join(process.env.XDG_CONFIG_HOME || home(".config"), "vibed");
export interface Prefs {
  id?: string;
  share?: boolean;
  /** last thing sent, to avoid sending the same again: payload hash, time, and what came back */
  last?: { hash: string; at: number; global: Global };
}
export function prefs(): Prefs {
  try {
    return JSON.parse(readFileSync(join(dir(), "prefs.json"), "utf8"));
  } catch {
    return {};
  }
}
export function savePrefs(p: Prefs) {
  try {
    mkdirSync(dir(), { recursive: true });
    writeFileSync(join(dir(), "prefs.json"), JSON.stringify(p, null, 2), { mode: 0o600 });
  } catch {}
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
const per100 = (n: number, prompts: number) => (prompts ? Math.round((n / prompts) * 1000) / 10 : 0);

const DAY = 86400000;
/**
 * Two one-way hashes, both re-keyed by the server with a secret before storage:
 * · `id`: a random UUID that only lives in ~/.config/vibed/prefs.json (not derived from the machine or account)
 * · `anchor`: the person's first active days of the year that are over 45 days old (date + prompt count);
 *   history that can no longer change, so a re-run that lost its prefs still updates the same entry.
 */
export function ids(s: Stats, rawId: string) {
  const cutoff = new Date(Date.now() - 45 * DAY).toISOString().slice(0, 10);
  const early = s.days.filter((d) => d.date < cutoff && d.prompts > 0).slice(0, 10);
  return {
    id: sha(`vibed-id:${rawId}`),
    anchor: early.length >= 5 ? sha(`vibed-anchor:${s.year}:${early.map((d) => `${d.date}=${d.prompts}`).join(",")}`) : null,
  };
}

/** Exactly what is sent. */
export function payload(s: Stats, version: string, rawId: string) {
  const t = s.totals;
  const months = Array(12).fill(0);
  for (const d of s.days) months[Number(d.date.slice(5, 7)) - 1] += d.tokens;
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
    ...ids(s, rawId),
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
    rates: {
      please: per100(s.words.please + s.words.thanks, t.prompts),
      sorry: per100(s.words.sorry, t.prompts),
      swears: per100(s.words.swears, t.prompts),
      interrupts: per100(s.words.interrupts, t.prompts),
      why: per100(s.words.why, t.prompts),
      fix: per100(s.words.fix, t.prompts),
      absolutelyRight: per100(s.words.absolutelyRight, t.prompts),
    },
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

/** Deletes what this person shared for a year (matched by their id or early-history hash). */
export async function forget(year: number, idHashes: { id: string; anchor: string | null }): Promise<number | null> {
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
