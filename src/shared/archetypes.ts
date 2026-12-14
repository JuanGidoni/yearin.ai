// Single source of truth for archetype rules, scoring, and unlocked achievements.
// Shared by the CLI stats builder and the video renderer so thresholds never drift.
import type { Archetype, Stats } from "./types.ts";
import { compact } from "./format.ts";

export interface ArchetypeRule {
  id: string;
  shortName: string;
  score(s: Stats): number;
  build(s: Stats): Archetype;
}

const per100 = (s: Stats, n: number) => (s.totals.prompts ? (n / s.totals.prompts) * 100 : 0);

export const ARCHETYPE_RULES: readonly ArchetypeRule[] = [
  {
    id: "whale",
    shortName: "Token Whale",
    score: (s) => s.totals.tokens / 2e9,
    build: (s) => ({ id: "whale", title: "The Token Whale", line: `${compact(s.totals.tokens)} tokens. Few people on Earth burned more.` }),
  },
  {
    id: "polite",
    shortName: "Diplomat",
    score: (s) => per100(s, s.words.please + s.words.thanks) / 12,
    build: (s) => ({ id: "polite", title: "The Diplomat", line: `You said please and thanks ${s.words.please + s.words.thanks} times. The machines will remember.` }),
  },
  {
    id: "owl",
    shortName: "Night Owl",
    score: (s) => s.nightShare / 0.18,
    build: (s) => ({ id: "owl", title: "The Night Owl", line: `${Math.round(s.nightShare * 100)}% of your prompts were sent between midnight and 5 AM.` }),
  },
  {
    id: "bird",
    shortName: "Early Bird",
    score: (s) => s.earlyShare / 0.22,
    build: (s) => ({ id: "bird", title: "The Early Bird", line: `${Math.round(s.earlyShare * 100)}% of your prompts landed before 9 AM.` }),
  },
  {
    id: "streak",
    shortName: "Machine",
    score: (s) => s.streak.longest / 30,
    build: (s) => ({ id: "streak", title: "The Machine", line: `${s.streak.longest} days in a row. You never stopped.` }),
  },
  {
    id: "marathon",
    shortName: "Marathoner",
    score: (s) => (s.longestSession?.ms || 0) / (6 * 3600000),
    build: (s) => ({ id: "marathon", title: "The Marathoner", line: `Your longest session ran ${Math.round((s.longestSession?.ms || 0) / 3600000)} hours of active work.` }),
  },
  {
    id: "poly",
    shortName: "Polyglot",
    score: (s) => s.agents.length / 3.5,
    build: (s) => ({ id: "poly", title: "The Polyglot", line: `You worked with ${s.agents.length} different AI agents this year.` }),
  },
  {
    id: "weekend",
    shortName: "Weekend",
    score: (s) => s.weekendShare / 0.33,
    build: (s) => ({ id: "weekend", title: "The Weekend Warrior", line: `${Math.round(s.weekendShare * 100)}% of your prompts happened on weekends.` }),
  },
  {
    id: "boss",
    shortName: "Director",
    score: (s) => per100(s, s.words.interrupts) / 6,
    build: (s) => ({ id: "boss", title: "The Director", line: `You stopped your agents ${s.words.interrupts} times to set them straight.` }),
  },
  {
    id: "delegator",
    shortName: "Delegator",
    score: (s) => (s.totals.prompts ? s.totals.toolCalls / s.totals.prompts / 25 : 0),
    build: (s) => ({ id: "delegator", title: "The Delegator", line: `Every prompt set off ${Math.round(s.totals.prompts ? s.totals.toolCalls / s.totals.prompts : 0)} tool calls on average.` }),
  },
  {
    id: "spicy",
    shortName: "Hothead",
    score: (s) => per100(s, s.words.swears) / 4,
    build: (s) => ({ id: "spicy", title: "The Hothead", line: `${s.words.swears} swear words. Your agents have seen things.` }),
  },
];

export const ACHIEVEMENTS: readonly [string, string][] = [...ARCHETYPE_RULES.map((r): [string, string] => [r.id, r.shortName]), ["vibe", "Vibe Coder"]];

/** One deterministic persona from the strongest habit. */
export function pickArchetype(s: Stats): Archetype {
  let bestScore = -1;
  let bestRule: ArchetypeRule | null = null;
  for (const rule of ARCHETYPE_RULES) {
    const sc = rule.score(s);
    if (sc > bestScore) {
      bestScore = sc;
      bestRule = rule;
    }
  }
  if (bestRule && bestScore >= 1) return bestRule.build(s);
  return { id: "vibe", title: "The Vibe Coder", line: "Steady prompts, good taste, shipped code." };
}

/** All achievements unlocked by `s` (the primary archetype is always included). */
export function unlockedAchievements(s: Stats): Set<string> {
  const set = new Set<string>([s.archetype.id]);
  for (const rule of ARCHETYPE_RULES) {
    if (rule.score(s) >= 1) set.add(rule.id);
  }
  return set;
}
