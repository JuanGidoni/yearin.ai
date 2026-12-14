// Only the ranking fields below leave the machine, after a separate choice from publishing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { home, writeAtomicJSON } from "./fsutil.ts";
import type { Stats, Global } from "../shared/types.ts";
import { PUBLIC_AGENTS, ARCHETYPE_IDS, round3 } from "../shared/known.ts";

declare const YEARIN_AI_API: string;
/** API origin, set at build time (YEARIN_AI_API_URL) or at run time with the same variable. */
export function apiOrigin(value: string) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("Sharing requires an HTTPS origin outside localhost.");
  }
  return url.origin;
}
const configured = process.env.YEARIN_AI_API_URL || (typeof YEARIN_AI_API === "string" ? YEARIN_AI_API : "");
export const API = configured && apiOrigin(configured);

const prefsFile = (name = "yearin.ai") => join(process.env.XDG_CONFIG_HOME || home(".config"), name, "prefs.json");
export interface Prefs {
  id?: string;
  origin?: string;
}
export function prefs(): Prefs {
  for (const name of ["yearin.ai", "vibeyear", "vibed"]) {
    try {
      const p: Prefs = JSON.parse(readFileSync(prefsFile(name), "utf8"));
      // Retain the local key for deletion. Never carry consent between runs.
      if (name !== "yearin.ai" || p.origin !== API) return { id: p.id };
      return { id: p.id, origin: API };
    } catch (e: any) {
      if (e.code !== "ENOENT") break;
    }
  }
  return {};
}
export function savePrefs(p: Prefs) {
  if (!writeAtomicJSON(prefsFile(), { ...p, origin: API }, true)) throw new Error("Could not save your local ranking preferences.");
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
// Keep the previous install hash format so --forget still works with existing rows.
// The Worker re-keys this credential per year. No session-derived identifier is sent.
export const rankingId = (raw: string) =>
  sha(API && API !== "https://yearin.ai" ? `yearin-ranking:${API}:${raw}` : `vibed-id:${raw}`);

function habits(s: Stats) {
  const marathon = Math.round((s.longestSession?.ms || 0) / 60000);
  if (s.totals.prompts < 100 || s.totals.activeDays < 7) return { marathon };
  const ratio = (value: number, base = s.totals.prompts) => base ? Math.round(1000 * value / base) / 10 : 0;
  return {
    night: ratio(s.nightShare, 1),
    early: ratio(s.hours[5] + s.hours[6] + s.hours[7], s.hours.reduce((a,b) => a+b, 0)),
    weekend: ratio(s.weekendShare, 1),
    ...(s.matches && { polite: ratio(s.matches.polite), rage: ratio(s.matches.rage), sorry: ratio(s.matches.sorry) }),
    stops: ratio(s.words.interrupts),
    marathon,
    again: ratio(s.words.continue),
  };
}

export function payload(s: Stats, raw: string) {
  const t = s.totals;
  return {
    id: rankingId(raw),
    year: s.year,
    tokens: round3(t.tokens),
    ...(t.prompts >= 100 && t.activeDays >= 7 && Number.isFinite(t.output) && { delegators: round3(t.output / t.prompts) }),
    ...(s.matches && { habits: habits(s) }),
    cost: round3(t.cost),
    prompts: round3(t.prompts),
    activeDays: t.activeDays,
    streak: s.streak.longest,
    lines: round3(t.linesAdded),
    archetype: ARCHETYPE_IDS.includes(s.archetype.id) ? s.archetype.id : null,
    agents: s.agents.filter(a => PUBLIC_AGENTS.has(a.id)).slice(0, PUBLIC_AGENTS.size)
      .map(a => ({ id: a.id, tokens: round3(a.tokens) })),
  };
}
export type Payload = ReturnType<typeof payload>;

/** Refresh consent and remove any previous public association, even for unchanged scores. */
export async function compare(body: Payload): Promise<Global | null> {
  if (!API) return null;
  try {
    const res = await fetch(`${API}/api/v1/share`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const g = (await res.json()) as Global;
    if (typeof g?.total !== "number") return null;
    return g;
  } catch {
    return null;
  }
}

export const installId = (p: Prefs) => p.id || randomUUID();

/** Only the local credential can delete a ranking entry. */
export async function forget(year: number, raw: string): Promise<number | null> {
  if (!API) return null;
  try {
    const res = await fetch(`${API}/api/v1/share`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ year, id: rankingId(raw) }),
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { deleted: number }).deleted;
  } catch {
    return null;
  }
}
