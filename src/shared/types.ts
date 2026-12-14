export interface Archetype {
  id: string;
  title: string;
  line: string;
}
export interface Named {
  name: string;
  count: number;
}
/** Where you stand among everyone who shared: fraction of people below you, per metric (0–1). */
export interface Global {
  ranks?: import("./rankings.ts").Place[];
  personality?: number;
  total: number;
  /** fewer people than the server's minimum have shared: no percentiles yet */
  early?: boolean;
  tokens?: number;
  cost?: number;
  prompts?: number;
  activeDays?: number;
  streak?: number;
  lines?: number;
  /** country Cloudflare saw (two letters) and, once it has enough people, your rank in it */
  country?: string;
  countryTotal?: number;
  countryTokens?: number;
}
export interface Stats {
  publicUrl?: string;
  version: 1;
  year: number;
  generatedAt: number;
  collectMs: number;
  totals: {
    tokens: number;
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reasoning: number;
    cost: number;
    prompts: number;
    sessions: number;
    messages: number;
    toolCalls: number;
    activeDays: number;
    activeHours: number;
    linesAdded: number;
    linesRemoved: number;
    projects: number;
    promptWords: number;
  };
  agents: { id: string; name: string; tokens: number; cost: number; prompts: number; sessions: number; messages: number; toolCalls: number; first: number; last: number }[];
  models: { id: string; name: string; agent: string; tokens: number; cost: number; messages: number; first: number; last: number }[];
  days: { date: string; tokens: number; prompts: number; messages: number; cost: number }[];
  hours: number[];
  weekdays: number[];
  streak: { longest: number; start: string; end: string; current: number };
  busiestDay: { date: string; tokens: number; prompts: number } | null;
  peakHour: number;
  nightShare: number;
  earlyShare: number;
  weekendShare: number;
  favoriteWeekday: number;
  longestSession: { agent: string; ms: number; start: number; project: string; prompts: number } | null;
  avgSessionMin: number;
  projects: { path: string; name: string; prompts: number; tokens: number; agents: string[] }[];
  tools: Named[];
  commands: Named[];
  languages: Named[];
  slash: Named[];
  favoritePrompt: { text: string; count: number } | null;
  words: Record<"please" | "thanks" | "sorry" | "swears" | "absolutelyRight" | "interrupts" | "fix" | "continue" | "ultrathink" | "why", number>;
  prompt: { avgWords: number; longest: number };
  archetype: Archetype;
  notes: string[];
  matches?: { polite: number; rage: number; sorry: number };
  global?: Global;
}
