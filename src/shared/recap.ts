// The same allowlist runs before upload and again on the Worker. Never spread a private Stats object.
import type { Stats } from "./types.ts";
import { ACHIEVEMENTS } from "./archetypes.ts";
import { LANGUAGES, PUBLIC_AGENTS as agents, TOOL_FAMILIES } from "./known.ts";

export const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
// A random 256-bit edit key commits to one UUID. Knowing a link never grants
// write access, even after deletion, and the server needs no list of retired links.
export async function recapId(key: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("yearin.ai/recap/" + key));
  const bytes = new Uint8Array(digest, 0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

const titles = new Map(ACHIEVEMENTS);
titles.set("weekend", "Weekend Warrior");
const count = (n: unknown, max = 1e14) => typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n))) : 0;
const list = (v: unknown, max: number) => Array.isArray(v) ? v.slice(0, max) : [];
const series = (a: unknown, n: number) => Array.from({ length: n }, (_, i) => count(Array.isArray(a) ? a[i] : 0));
const named = (v: unknown, allowed: string[]) => list(v, 10).filter(x => allowed.includes(x?.name)).map(x => ({name: String(x.name), count: count(x.count)}));
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export function publicStats(input: unknown): Stats | null {
  const s = input as Partial<Stats> | null;
  const year = s?.year, t = s?.totals, id = s?.archetype?.id;
  if (typeof year !== "number" || !id || !t || !s || !Number.isInteger(year) || year < 2020 || year > 2100 || !titles.has(id) || !Number.isSafeInteger(t?.tokens) || t.tokens < 0) return null;
  const crew = list(s.agents, agents.size).filter(a => agents.has(a?.id)).map(a => ({
    id: String(a.id), name: agents.get(a.id)!, tokens: count(a.tokens), sessions: count(a.sessions), prompts: count(a.prompts),
    messages: 0, cost: 0, toolCalls: 0, first: 0, last: 0,
  }));
  if (!crew.length) return null;
  const days = list(s.days, 366)
    .filter(d => typeof d?.date === "string" && /^\d{4}-\d\d-\d\d$/.test(d.date) && d.date.startsWith(year + "-"))
    .map(d => ({ date: String(d.date), tokens: count(d.tokens), prompts: count(d.prompts), messages: 0, cost: 0 }));
  const hours = series(s.hours, 24), weekdays = series(s.weekdays, 7);
  const title = "The " + titles.get(id);
  const activeDays = count(t.activeDays, 366);
  const languages = named(s.languages, LANGUAGES);
  const line = [crew[0].name, ...languages.slice(0, 3).map(x => x.name)].join(" · ");
  return {
    version: 1, year, generatedAt: 0, collectMs: 0,
    totals: {
      tokens: count(t.tokens), prompts: count(t.prompts), sessions: count(t.sessions), activeDays,
      activeHours: count(t.activeHours, 8784), linesAdded: count(t.linesAdded), linesRemoved: count(t.linesRemoved),
      input: count(t.input), output: count(t.output), cacheRead: count(t.cacheRead), cacheWrite: count(t.cacheWrite),
      toolCalls: count(t.toolCalls), cost: 0, projects: 0, reasoning: 0, messages: 0, promptWords: 0,
    },
    archetype: { id, title, line }, agents: crew, days, hours, weekdays,
    peakHour: sum(hours) ? hours.indexOf(Math.max(...hours)) : -1,
    favoriteWeekday: weekdays.indexOf(Math.max(...weekdays)),
    nightShare: sum(hours.slice(0, 5)) / (sum(hours) || 1), earlyShare: sum(hours.slice(0, 9)) / (sum(hours) || 1),
    weekendShare: (weekdays[0] + weekdays[6]) / (sum(weekdays) || 1),
    streak: { longest: count(s.streak?.longest, 366), current: 0, start: "", end: "" },
    languages, tools: named(s.tools, TOOL_FAMILIES),
    longestSession: null, busiestDay: null, avgSessionMin: 0, favoritePrompt: null,
    models: [], projects: [], commands: [], slash: [], notes: [], prompt: { avgWords: 0, longest: 0 },
    words: { please: 0, thanks: 0, sorry: 0, swears: 0, absolutelyRight: 0, interrupts: 0, fix: 0, continue: 0, ultrathink: 0, why: 0 },
  };
}

// Keep the wire and database representation smaller than the player model.
// Rebuild labels and empty private fields only when rendering a page.
export function publicSnapshot(input: unknown) {
  const s = publicStats(input);
  if (!s) return null;
  const t = s.totals;
  return {
    year: s.year,
    archetype: { id: s.archetype.id },
    totals: {
      tokens: t.tokens, prompts: t.prompts, sessions: t.sessions, activeDays: t.activeDays,
      activeHours: t.activeHours, linesAdded: t.linesAdded, linesRemoved: t.linesRemoved,
      input: t.input, output: t.output, cacheRead: t.cacheRead, cacheWrite: t.cacheWrite, toolCalls: t.toolCalls,
    },
    streak: { longest: s.streak.longest },
    agents: s.agents.map(({ id, tokens, sessions, prompts }) => ({ id, tokens, sessions, prompts })),
    days: s.days.map(({ date, tokens, prompts }) => ({ date, tokens, prompts })),
    hours: s.hours, weekdays: s.weekdays, languages: s.languages, tools: s.tools,
  };
}
