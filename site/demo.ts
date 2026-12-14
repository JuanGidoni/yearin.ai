// Made-up stats for the landing page demo (deterministic, no real person's data).
import type { Stats } from "../src/shared/types.ts";

export function demoStats(year = 2026): Stats {
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const days: Stats["days"] = [];
  const start = new Date(year, 1, 9);
  for (let i = 0; i < 300; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    if (d.getFullYear() !== year) break;
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    if (rnd() < (weekend ? 0.45 : 0.12)) continue;
    const prompts = Math.round((weekend ? 6 : 18) * (0.4 + rnd() * 1.6) * (1 + i / 300));
    days.push({ date: `${year}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, prompts, messages: prompts * 22, tokens: prompts * 1_450_000, cost: prompts * 0.62 });
  }
  const hours = [14, 9, 5, 2, 1, 1, 2, 6, 18, 41, 66, 72, 48, 55, 71, 80, 77, 69, 52, 44, 61, 74, 58, 31];
  const prompts = hours.reduce((a, b) => a + b, 0) * 7;
  const tokens = 4_812_000_000;
  return {
    version: 1,
    year,
    generatedAt: Date.now(),
    collectMs: 640,
    totals: {
      tokens,
      input: 9_100_000,
      output: 41_300_000,
      cacheRead: 4_650_000_000,
      cacheWrite: 111_600_000,
      reasoning: 12_000_000,
      cost: 2_418,
      prompts,
      sessions: 912,
      messages: 98_400,
      toolCalls: 61_220,
      activeDays: days.length,
      activeHours: 402,
      linesAdded: 184_906,
      linesRemoved: 52_311,
      projects: 37,
      promptWords: prompts * 41,
    },
    agents: [
      { id: "claude", name: "Claude Code", tokens: 3_290_000_000, cost: 1_604, prompts: Math.round(prompts * 0.58), sessions: 512, messages: 61_000, toolCalls: 40_100, first: 0, last: 0 },
      { id: "codex", name: "Codex", tokens: 1_020_000_000, cost: 512, prompts: Math.round(prompts * 0.24), sessions: 240, messages: 24_000, toolCalls: 15_200, first: 0, last: 0 },
      { id: "antigravity", name: "Antigravity", tokens: 341_000_000, cost: 189, prompts: Math.round(prompts * 0.1), sessions: 101, messages: 8_900, toolCalls: 4_100, first: 0, last: 0 },
      { id: "opencode", name: "OpenCode", tokens: 161_000_000, cost: 113, prompts: Math.round(prompts * 0.08), sessions: 59, messages: 4_500, toolCalls: 1_820, first: 0, last: 0 },
    ],
    models: [
      { id: "claude-opus-5-5", name: "Opus 5.5", agent: "claude", tokens: 2_710_000_000, cost: 1_310, messages: 50_000, first: 0, last: 0 },
      { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", agent: "codex", tokens: 1_020_000_000, cost: 512, messages: 24_000, first: 0, last: 0 },
      { id: "claude-sonnet-5-5", name: "Sonnet 5.5", agent: "claude", tokens: 580_000_000, cost: 294, messages: 11_000, first: 0, last: 0 },
      { id: "gemini-3-pro", name: "Gemini 3 Pro", agent: "gemini", tokens: 341_000_000, cost: 189, messages: 8_900, first: 0, last: 0 },
    ],
    days,
    hours,
    weekdays: [310, 980, 1120, 1065, 1201, 890, 286],
    streak: { longest: 27, start: `${year}-09-02`, end: `${year}-09-28`, current: 6 },
    busiestDay: { date: `${year}-10-14`, tokens: 92_000_000, prompts: 141 },
    peakHour: 15,
    nightShare: 0.024,
    earlyShare: 0.03,
    weekendShare: 0.106,
    favoriteWeekday: 4,
    longestSession: { agent: "Claude Code", ms: 5.6 * 3600000, start: Date.now(), project: "side-project", prompts: 64 },
    avgSessionMin: 23,
    projects: [{ path: "~/code/side-project", name: "side-project", prompts: 1200, tokens: 1e9, agents: ["Claude Code", "Codex"] }],
    tools: [
      { name: "Shell", count: 28_400 },
      { name: "Edit", count: 12_950 },
      { name: "Read", count: 11_210 },
    ],
    commands: [{ name: "git", count: 6_100 }],
    languages: [
      { name: "TypeScript", count: 6_200 },
      { name: "Python", count: 2_100 },
      { name: "CSS", count: 900 },
    ],
    slash: [{ name: "/clear", count: 220 }],
    favoritePrompt: { text: "ship it", count: 96 },
    words: { please: 212, thanks: 187, sorry: 9, swears: 23, absolutelyRight: 64, interrupts: 141, fix: 402, continue: 233, ultrathink: 12, why: 175 },
    prompt: { avgWords: 41, longest: 2_400 },
    archetype: { id: "polite", title: "The Diplomat", line: "You said please and thanks 399 times. The machines will remember." },
    notes: [],
  };
}
