// Turns the raw collected data into the Stats document the web page and the video read.
import { dayKey, projectName, totalTokens, type Data } from "./collector.ts";
import type { Stats } from "../shared/types.ts";
import { prettyModel } from "../shared/format.ts";
import { pickArchetype } from "../shared/archetypes.ts";
export { pickArchetype as archetype };

const top = <T,>(o: Record<string, number>, n: number, map: (k: string, v: number) => T) =>
  Object.entries(o)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => map(k, v));

export function buildStats(d: Data, year: number, names: Record<string, string>, collectMs: number): Stats {
  const sessionsByAgent: Record<string, number> = Object.create(null);
  let sessions = 0, activeMs = 0, promptedMs = 0, withPrompts = 0;
  let longestSession: Data["sessions"][string] | null = null;
  for (const key in d.sessions) {
    const s = d.sessions[key];
    sessions++;
    sessionsByAgent[s.agent] = (sessionsByAgent[s.agent] || 0) + 1;
    activeMs += s.active;
    if (s.prompts > 0) {
      withPrompts++;
      promptedMs += s.active;
    }
    if (!longestSession || s.active > longestSession.active || (s.active === longestSession.active && s.start < longestSession.start)) longestSession = s;
  }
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
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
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
  const nowDate = new Date();
  const todayNoon = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 12).getTime();
  for (let t = todayNoon; set.has(dayKey(t)) || (current === 0 && set.has(dayKey(t - 86400000))); t -= 86400000) if (set.has(dayKey(t))) current++;
  const longestStart = longestEnd ? dayKey(new Date(longestEnd + "T12:00:00").getTime() - (longest - 1) * 86400000) : "";

  const busiest = days.reduce<(typeof days)[number] | null>((b, x) => (!b || x.tokens + x.prompts * 1e5 > b.tokens + b.prompts * 1e5 ? x : b), null);

  const rawHourTotal = d.hours.reduce((a, b) => a + b, 0);
  const hourTotal = rawHourTotal || 1;
  const peakHour = d.hours.indexOf(Math.max(...d.hours));
  const night = (d.hours[0] + d.hours[1] + d.hours[2] + d.hours[3] + d.hours[4]) / hourTotal;
  const early = (d.hours[5] + d.hours[6] + d.hours[7] + d.hours[8]) / hourTotal;
  const wdTotal = d.weekdays.reduce((a, b) => a + b, 0) || 1;
  const weekend = (d.weekdays[0] + d.weekdays[6]) / wdTotal;
  const favoriteWeekday = d.weekdays.indexOf(Math.max(...d.weekdays));

  const projects = Object.entries(d.projects)
    .map(([path, p]) => ({ path, name: projectName(path), prompts: p.prompts, tokens: p.tokens, agents: Object.keys(p.agents).map((a) => names[a] || a) }))
    .filter((p) => p.name && p.name !== "~" && (p.prompts > 0 || p.tokens > 0))
    .sort((a, b) => b.prompts - a.prompts || b.tokens - a.tokens);

  // No need to sort thousands of prompts. Break ties independently of worker completion order.
  let fav: Stats["favoritePrompt"] = null;
  for (const text in d.shortPrompts) {
    const count = d.shortPrompts[text];
    if (count >= 3 && (!fav || count > fav.count || (count === fav.count && text < fav.text))) fav = { text, count };
  }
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
      sessions,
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
    peakHour: rawHourTotal > 0 ? peakHour : -1,
    nightShare: night,
    earlyShare: early,
    weekendShare: weekend,
    favoriteWeekday,
    longestSession: longestSession && longestSession.active > 0
      ? { agent: names[longestSession.agent] || longestSession.agent, ms: longestSession.active, start: longestSession.start, project: projectName(longestSession.project), prompts: longestSession.prompts }
      : null,
    avgSessionMin: withPrompts ? promptedMs / withPrompts / 60000 : 0,
    projects: projects.slice(0, 8),
    tools: top(d.tools, 8, (name, count) => ({ name, count })),
    commands: top(d.commands, 8, (name, count) => ({ name, count })),
    languages: top(d.languages, 8, (name, count) => ({ name, count })),
    slash: top(d.slash, 6, (name, count) => ({ name, count })),
    favoritePrompt: fav,
    matches: { ...d.matches },
    words: { ...d.words },
    prompt: { avgWords: prompts ? d.prompts.words / prompts : 0, longest: d.prompts.longest },
    archetype: { id: "vibe", title: "", line: "" },
    notes: [...new Set(d.notes)],
  };
  s.archetype = pickArchetype(s);
  return s;
}
