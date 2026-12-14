import { compact, duration, money } from "./format.ts";
import type { Global } from "./types.ts";

export const MIN_GROUP = 30;
export const METRICS = {
  tokens: ["Token Whales", "Tokens consumed"],
  cost: ["Big Spenders", "Estimated API value"],
  streak: ["Unstoppable", "Longest streak in days"],
  activeDays: ["Always Online", "Active days"],
  prompts: ["Prompt Masters", "Prompts sent"],
  lines: ["Code Machines", "Lines added"],
  agents: ["Agent Collectors", "Different agents used"],
  delegators: ["Master Delegators", "Output tokens per prompt"],
  power: ["Power Users", "Tokens per active day"],
  minimal: ["Minimalists", "Fewest prompts per million tokens"],
  night: ["Night Owls", "Activity from midnight to 5 am"],
  early: ["Early Birds", "Activity from 5 to 8 am"],
  weekend: ["Weekend Warriors", "Weekend activity"],
  rage: ["Rage Prompters", "Prompts with swear words"],
  polite: ["The Diplomats", "Prompts with please or thanks"],
  sorry: ["AI Apologists", "Prompts with apologies"],
  stops: ["Control Freaks", "Interruptions per 100 prompts"],
  marathon: ["Marathoners", "Longest active session"],
  again: ["Just Continue", "Short go-ahead prompts"],
} as const;
export type Metric = keyof typeof METRICS;
export const metrics = Object.keys(METRICS) as Metric[];
export const habits = metrics.slice(10);
export const relative = (m: Metric) => metrics.indexOf(m) >= 7 && m !== "marathon";
export const linkable = (m: Metric) => !habits.includes(m) && m !== "cost";
export function score(m: Metric, v: number) {
  if (m === "cost") return money(v);
  if (m === "marathon") return duration(v * 60000);
  if (habits.includes(m) && m !== "stops") return +v.toFixed(1) + "%";
  if (v >= 1000) return compact(v);
  return String(+v.toPrecision(4));
}
export type Place = { metric: Metric; position: number; total: number; ties: number; local?: number; localTotal?: number };
// Share a position for ties. Use the middle of the tie for the percentile.
export function fraction(p: Place) {
  return (p.position + (p.ties - 1) / 2) / p.total;
}
export function percentile(p: Place) {
  return "Top " + (Math.ceil(fraction(p) * 1000) / 10) + "%";
}
export const best = (g?: Global) => (g?.ranks ?? []).filter(r => Object.hasOwn(METRICS, r.metric))
  .sort((a,b) => fraction(a) - fraction(b)).slice(0, 3);
export const rarity = (g: Global) => g.personality ? (Math.ceil(1000 * g.personality / g.total) / 10) + "%" : "";
