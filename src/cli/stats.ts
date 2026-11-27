// Turns the raw collected data into the Stats document the web page and the video read.
import { dayKey, projectName, totalTokens, type Data } from "./collector.ts";
import type { Stats, Archetype } from "../shared/types.ts";
import { prettyModel } from "../shared/format.ts";

const top = <T,>(o: Record<string, number>, n: number, map: (k: string, v: number) => T) =>
  Object.entries(o)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => map(k, v));

export function buildStats(d: Data, year: number, names: Record<string, string>, collectMs: number): Stats {
  const sessions = Object.values(d.sessions);
  const sessionsByAgent: Record<string, number> = {};
  for (const s of sessions) sessionsByAgent[s.agent] = (sessionsByAgent[s.agent] || 0) + 1;
  const agents = Object.entries(d.agents)
    .map(([id, a]) => ({
      id,
      name: names[id] || id,
      tokens: totalTokens(a.usage),
      cost: a.cost,
      prompts: a.prompts,
      sessions: sessionsByAgent[id] || 0,
      messages: a.messages,
      toolCalls: a.toolCalls,
      first: a.first,
      last: a.last,
    }))
    .filter((a) => a.tokens > 0 || a.prompts > 0 || a.messages > 0)
    .sort((a, b) => b.tokens - a.tokens || b.prompts - a.prompts);

  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  let cost = 0, messages = 0, toolCalls = 0;
  for (const a of Object.values(d.agents)) {
    usage.input += a.usage.input;
    usage.output += a.usage.output;
    usage.cacheRead += a.usage.cacheRead;
    usage.cacheWrite += a.usage.cacheWrite;
    usage.reasoning += a.usage.reasoning;
    cost += a.cost;
    messages += a.messages;
    toolCalls += a.toolCalls;
  }
  const tokens = usage.input + usage.output + usage.cacheRead + usage.cacheWrite;

  // merge model ids that are the same model written differently (claude-opus-4.6 / claude-opus-4-6)
  const modelMap = new Map<string, { id: string; name: string; agent: string; tokens: number; cost: number; messages: number; first: number; last: number }>();
  for (const [id, m] of Object.entries(d.models)) {
    const name = prettyModel(id);
    const t = totalTokens(m.usage);
    const e = modelMap.get(name);
    if (e) {
      e.tokens += t;
      e.cost += m.cost;
      e.messages += m.messages;
      e.first = Math.min(e.first, m.first);
      e.last = Math.max(e.last, m.last);
    } else modelMap.set(name, { id, name, agent: m.agent, tokens: t, cost: m.cost, messages: m.messages, first: m.first, last: m.last });
  }
  const models = [...modelMap.values()].filter((m) => m.tokens > 0).sort((a, b) => b.tokens - a.tokens);

  const days = Object.entries(d.days)
    .map(([date, v]) => ({ date, tokens: Math.round(v.tokens), prompts: v.prompts, messages: v.messages, cost: v.cost }))
    .filter((v) => v.tokens > 0 || v.prompts > 0 || v.messages > 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const activeDays = days.length;

  // streaks over calendar days
  const set = new Set(days.map((x) => x.date));
  let longest = 0, longestEnd = "", run = 0, prev = "";
  for (const x of days) {
    const expected = prev ? dayKey(new Date(prev + "T12:00:00").getTime() + 86400000) : "";
    run = prev && x.date === expected ? run + 1 : 1;
    if (run > longest) {
      longest = run;
      longestEnd = x.date;
    }
    prev = x.date;
  }
  let current = 0;
  for (let t = Date.now(); set.has(dayKey(t)) || (current === 0 && set.has(dayKey(t - 86400000))); t -= 86400000) if (set.has(dayKey(t))) current++;
  const longestStart = longestEnd ? dayKey(new Date(longestEnd + "T12:00:00").getTime() - (longest - 1) * 86400000) : "";

  const busiest = days.reduce<(typeof days)[number] | null>((b, x) => (!b || x.tokens + x.prompts * 1e5 > b.tokens + b.prompts * 1e5 ? x : b), null);

  const hourTotal = d.hours.reduce((a, b) => a + b, 0) || 1;
  const peakHour = d.hours.indexOf(Math.max(...d.hours));
  const night = (d.hours[0] + d.hours[1] + d.hours[2] + d.hours[3] + d.hours[4]) / hourTotal;
  const early = (d.hours[5] + d.hours[6] + d.hours[7] + d.hours[8]) / hourTotal;
  const wdTotal = d.weekdays.reduce((a, b) => a + b, 0) || 1;
  const weekend = (d.weekdays[0] + d.weekdays[6]) / wdTotal;
  const favoriteWeekday = d.weekdays.indexOf(Math.max(...d.weekdays));

  const longestSession = sessions.reduce<(typeof sessions)[number] | null>((b, s) => (!b || s.active > b.active ? s : b), null);
  const activeMs = sessions.reduce((a, s) => a + s.active, 0);
  const withPrompts = sessions.filter((s) => s.prompts > 0);

  const projects = Object.entries(d.projects)
    .map(([path, p]) => ({ path, name: projectName(path), prompts: p.prompts, tokens: p.tokens, agents: Object.keys(p.agents).map((a) => names[a] || a) }))
    .filter((p) => p.name && p.name !== "~" && (p.prompts > 0 || p.tokens > 0))
    .sort((a, b) => b.prompts - a.prompts || b.tokens - a.tokens);

  const fav = top(d.shortPrompts, 1, (k, v) => ({ text: k, count: v }))[0];
  const prompts = d.prompts.count;

  const s: Stats = {
    version: 1,
    year,
    generatedAt: Date.now(),
    collectMs: Math.round(collectMs),
    totals: {
      tokens,
      ...usage,
      cost,
      prompts,
      sessions: sessions.length,
      messages,
      toolCalls,
      activeDays,
      activeHours: activeMs / 3600000,
      linesAdded: d.lines.added,
      linesRemoved: d.lines.removed,
      projects: projects.length,
      promptWords: d.prompts.words,
    },
    agents,
    models: models.slice(0, 12),
    days,
    hours: d.hours,
    weekdays: d.weekdays,
    streak: { longest, start: longestStart, end: longestEnd, current },
    busiestDay: busiest ? { date: busiest.date, tokens: busiest.tokens, prompts: busiest.prompts } : null,
    peakHour: hourTotal > 1 ? peakHour : -1,
    nightShare: night,
    earlyShare: early,
    weekendShare: weekend,
    favoriteWeekday,
    longestSession: longestSession && longestSession.active > 0
      ? { agent: names[longestSession.agent] || longestSession.agent, ms: longestSession.active, start: longestSession.start, project: projectName(longestSession.project), prompts: longestSession.prompts }
      : null,
    avgSessionMin: withPrompts.length ? withPrompts.reduce((a, s) => a + s.active, 0) / withPrompts.length / 60000 : 0,
    projects: projects.slice(0, 8),
    tools: top(d.tools, 8, (name, count) => ({ name, count })),
    commands: top(d.commands, 8, (name, count) => ({ name, count })),
    languages: top(d.languages, 8, (name, count) => ({ name, count })),
    slash: top(d.slash, 6, (name, count) => ({ name, count })),
    favoritePrompt: fav && fav.count >= 3 ? fav : null,
    words: { ...d.words },
    prompt: { avgWords: prompts ? d.prompts.words / prompts : 0, longest: d.prompts.longest },
    archetype: { id: "vibe", title: "", line: "" },
    notes: [...new Set(d.notes)],
  };
  s.archetype = archetype(s);
  return s;
}

/** One deterministic persona from the strongest habit. Scores are "how far past the threshold". */
export function archetype(s: Stats): Archetype {
  const t = s.totals;
  const per100 = (n: number) => (t.prompts ? (n / t.prompts) * 100 : 0);
  const cands: [number, Archetype][] = [
    [s.nightShare / 0.18, { id: "owl", title: "The Night Owl", line: `${Math.round(s.nightShare * 100)}% of your prompts were sent between midnight and 5 AM.` }],
    [s.earlyShare / 0.22, { id: "bird", title: "The Early Bird", line: `${Math.round(s.earlyShare * 100)}% of your prompts landed before 9 AM.` }],
    [s.weekendShare / 0.33, { id: "weekend", title: "The Weekend Warrior", line: `${Math.round(s.weekendShare * 100)}% of your prompts happened on weekends.` }],
    [s.agents.length / 3.5, { id: "poly", title: "The Polyglot", line: `You worked with ${s.agents.length} different AI agents this year.` }],
    [s.streak.longest / 30, { id: "streak", title: "The Machine", line: `${s.streak.longest} days in a row. You never stopped.` }],
    [(s.longestSession?.ms || 0) / (6 * 3600000), { id: "marathon", title: "The Marathoner", line: `Your longest session ran ${Math.round((s.longestSession?.ms || 0) / 3600000)} hours of active work.` }],
    [per100(s.words.please + s.words.thanks) / 12, { id: "polite", title: "The Diplomat", line: `You said please and thanks ${s.words.please + s.words.thanks} times. The machines will remember.` }],
    [per100(s.words.interrupts) / 6, { id: "boss", title: "The Director", line: `You stopped your agents ${s.words.interrupts} times to set them straight.` }],
    [t.prompts ? t.toolCalls / t.prompts / 25 : 0, { id: "delegator", title: "The Delegator", line: `Every prompt set off ${Math.round(t.prompts ? t.toolCalls / t.prompts : 0)} tool calls on average.` }],
    [t.tokens / 2e9, { id: "whale", title: "The Token Whale", line: `${compact(t.tokens)} tokens. Few people on Earth burned more.` }],
    [per100(s.words.swears) / 4, { id: "spicy", title: "The Hothead", line: `${s.words.swears} swear words. Your agents have seen things.` }],
  ];
  cands.sort((a, b) => b[0] - a[0]);
  const [score, best] = cands[0];
  if (score >= 1) return best;
  return { id: "vibe", title: "The Vibe Coder", line: "Steady prompts, good taste, shipped code." };
}

const compact = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : Math.round(n / 1e3) + "K");
