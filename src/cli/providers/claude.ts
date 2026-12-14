// Claude Code: ~/.claude/projects/**/*.jsonl (transcripts, pruned after ~30 days by default),
// plus ~/.claude/history.jsonl (every prompt typed) and ~/.claude/stats-cache.json (/stats aggregates), which outlive them.
import { join, sep } from "node:path";
import { Collector, dayKey, emptyUsage, projectKey, type Usage } from "../collector.ts";
import { exists, home, readJSON, walk, eachJSONL, type FileTask } from "../fsutil.ts";
import { eachLine } from "../lines.ts";
import type { Provider } from "./types.ts";

function roots(): string[] {
  const env = process.env.CLAUDE_CONFIG_DIR;
  const list = [...(env ? env.split(",").map((s) => s.trim()) : []), home(".claude"), home(".config", "claude")];
  return [...new Set(list)].filter((r) => exists(r));
}

interface State {
  seen: Map<string, number>;
}

const SKIP_TYPES = /"type":"(attachment|api-request|api-request-blob|api-request-shape|last-prompt|mode|permission-mode|session-owner|file-history-snapshot|file-history-delta|summary|queue-operation|system|progress|tools-used|atis-latch)"/;

function parseFile(file: string, c: Collector, st: State) {
  const sidechainFile = file.includes(`${sep}subagents${sep}`);
  let project = "";
  const linesBefore = { ...c.d.lines };
  let costState = null as { added: number; removed: number; ts: number } | null;
  eachLine(
    file,
    // decide from the first bytes: assistant turns, typed prompts and cost summaries; never tool outputs
    (head, len) =>
      // thinking blocks are a third of the bytes; the same message's next line repeats its usage
      (head.includes('"role":"assistant"') && !head.includes('"content":[{"type":"thinking"') && !head.includes('"content":[{"type":"redacted_thinking"')) ||
      (head.includes('"role":"user"') && !head.includes('"tool_use_id"') && !head.includes('"tool_result"')) ||
      head.startsWith('{"type":"cost-state"') ||
      (len >= 0 && len < 20000 && !head.includes('"role":') && head.includes('"type":"') && !SKIP_TYPES.test(head)),
    (text) => {
      let o: any;
      try {
        o = JSON.parse(text);
      } catch {
        return;
      }
      if (!project && o.cwd) project = projectKey(o.cwd);
      if (o.type === "cost-state") {
        if (!costState || o.totalLinesAdded >= costState.added) costState = { added: o.totalLinesAdded || 0, removed: o.totalLinesRemoved || 0, ts: o.startTime || Date.now() };
      } else if (o.type === "assistant" || o.message?.role === "assistant") assistant(o, c, st, project, sidechainFile);
      else if (o.type === "user" || o.message?.role === "user") user(o, c, project, sidechainFile);
    },
  );
  // cost-state carries exact line counts from Claude Code itself; prefer them over our estimate
  if (costState && (costState.added || costState.removed) && c.in(costState.ts)) {
    c.d.lines.added = linesBefore.added + costState.added;
    c.d.lines.removed = linesBefore.removed + costState.removed;
  }
}

function assistant(o: any, c: Collector, st: State, project: string, sidechainFile: boolean) {
  const msg = o.message;
  if (!msg) return;
  const t = Date.parse(o.timestamp);
  if (!(t >= c.from && t < c.to)) return;
  const model: string = msg.model || "";
  const u = msg.usage;
  if (u && model && model !== "<synthetic>") {
    const key = (msg.id || o.uuid) + ":" + (o.requestId || "");
    const out = u.output_tokens || 0;
    const prev = st.seen.get(key);
    if (prev === undefined) {
      st.seen.set(key, out);
      const usage: Usage = {
        input: u.input_tokens || 0,
        output: out,
        cacheRead: u.cache_read_input_tokens || 0,
        cacheWrite: u.cache_creation_input_tokens || 0,
        reasoning: u.output_tokens_details?.thinking_tokens || 0,
      };
      c.usage("claude", model, t, usage, { session: o.sessionId, project, sidechain: sidechainFile || o.isSidechain });
    } else if (out > prev) {
      // streamed duplicates: only add the extra output tokens
      st.seen.set(key, out);
      c.usage("claude", model, t, { ...emptyUsage(), output: out - prev }, { session: o.sessionId, project, sidechain: true, countMessage: false });
    }
  }
  const content = msg.content;
  if (Array.isArray(content)) {
    for (const b of content) {
      if (b?.type === "tool_use") c.tool("claude", b.name, t, b.input);
      else if (b?.type === "text" && typeof b.text === "string") c.assistantText(b.text, t);
    }
  }
}

function user(o: any, c: Collector, project: string, sidechainFile: boolean) {
  if (o.isMeta || o.isCompactSummary || o.isSidechain || sidechainFile) return;
  const t = Date.parse(o.timestamp);
  if (!(t >= c.from && t < c.to)) return;
  const content = o.message?.content;
  let text = "";
  if (typeof content === "string") text = content;
  else if (Array.isArray(content)) {
    for (const b of content) {
      if (b?.type === "tool_result") return;
      if (b?.type === "text" && typeof b.text === "string") text += (text ? "\n" : "") + b.text;
    }
  }
  if (!text) return;
  if (text.startsWith("[Request interrupted by user")) return c.interrupt(t);
  if (text.startsWith("<command-name>")) {
    const m = /<command-name>\/?([^<]+)<\/command-name>/.exec(text);
    if (m) c.slash("/" + m[1].replace(/^\//, ""), t);
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim();
    if (args) c.prompt("claude", t, args, { session: o.sessionId, project });
    else c.session("claude", o.sessionId, t, project);
    return;
  }
  if (/^\s*<(local-command|bash-|system-reminder|task-notification|user-prompt-submit-hook)/.test(text) || text.startsWith("Caveat: ")) return;
  c.prompt("claude", t, text, { session: o.sessionId, project });
}

export const claude: Provider = {
  id: "claude",
  name: "Claude Code",
  discover(from) {
    const tasks: FileTask[] = [];
    for (const r of roots()) {
      const base = join(r, "projects");
      // one task per file: the same message in two files is rare (≈0.05%), so balance beats grouping
      for (const f of walk(base, (n) => n.endsWith(".jsonl"), from, 4)) tasks.push({ provider: "claude", path: f.path, size: f.size, mtime: f.mtime, group: f.path });
    }
    return tasks;
  },
  state: () => ({ seen: new Map() }),
  parse: parseFile,
  /** history.jsonl + stats-cache.json fill the months whose transcripts were already pruned. */
  post(c, merged) {
    const sessions = merged.sessions;
    let earliest = Infinity;
    for (const k in sessions) if (k.startsWith("claude:") && sessions[k].start < earliest) earliest = sessions[k].start;
    const known = (id: string) => sessions["claude:" + id]?.prompts > 0;
    for (const r of roots()) {
      eachJSONL(join(r, "history.jsonl"), (h) => {
        const t = typeof h.timestamp === "number" ? h.timestamp : Date.parse(h.timestamp);
        if (!(t >= c.from && t < c.to)) return;
        if (h.sessionId ? known(h.sessionId) : t >= earliest) return;
        const text: string = typeof h.display === "string" ? h.display : "";
        const project = projectKey(h.project);
        if (text.startsWith("/")) {
          c.slash(text, t);
          c.session("claude", h.sessionId, t, project);
          return;
        }
        c.prompt("claude", t, text, { session: h.sessionId, project });
      });
      const sc = readJSON(join(r, "stats-cache.json"));
      if (sc && Array.isArray(sc.dailyModelTokens)) {
        const cutoff = earliest === Infinity ? "9999" : dayKey(earliest);
        const usage: Record<string, any> = sc.modelUsage || {};
        const dated: Record<string, number> = {};
        const split = (model: string, total: number): Usage => {
          const m = usage[model];
          const sum = m ? (m.inputTokens || 0) + (m.outputTokens || 0) + (m.cacheReadInputTokens || 0) + (m.cacheCreationInputTokens || 0) : 0;
          if (!sum) return { ...emptyUsage(), input: total };
          // Round cumulative boundaries so the four buckets always add up to
          // the original daily total, including very small samples.
          const f = total / sum;
          const input = Math.round((m.inputTokens || 0) * f);
          const fresh = Math.round(((m.inputTokens || 0) + (m.outputTokens || 0)) * f);
          const read = Math.round((sum - (m.cacheCreationInputTokens || 0)) * f);
          return {
            input,
            output: fresh - input,
            cacheRead: read - fresh,
            cacheWrite: total - read,
            reasoning: 0,
          };
        };
        let firstDaily = "9999";
        for (const e of sc.dailyModelTokens) {
          if (typeof e?.date !== "string") continue;
          if (e.date < firstDaily) firstDaily = e.date;
          for (const [model, n] of Object.entries<number>(e.tokensByModel || {})) {
            dated[model] = (dated[model] || 0) + n;
            if (e.date >= cutoff) continue;
            const t = new Date(e.date + "T12:00:00").getTime();
            c.dailyUsage("claude", model, e.date, t, split(model, n));
          }
        }
        // tokens from before the daily breakdown existed: count them in the year if it started this year
        const first = Date.parse(sc.firstSessionDate);
        if (cutoff > firstDaily && first >= c.from && first < c.to) {
          for (const [model, m] of Object.entries<any>(usage)) {
            const total = (m.inputTokens || 0) + (m.outputTokens || 0) + (m.cacheReadInputTokens || 0) + (m.cacheCreationInputTokens || 0);
            const rest = total - (dated[model] || 0);
            // no day for these: they count in totals, not in the heatmap
            if (rest > 1000 && model !== "<synthetic>") c.dailyUsage("claude", model, null, first, split(model, rest));
          }
        }
        if (Array.isArray(sc.dailyActivity)) {
          for (const e of sc.dailyActivity) {
            if (typeof e?.date !== "string" || e.date >= cutoff) continue;
            const t = new Date(e.date + "T12:00:00").getTime();
            if (!c.in(t)) continue;
            const d = (c.d.days[e.date] ??= { prompts: 0, messages: 0, tokens: 0, cost: 0 });
            d.messages += e.messageCount || 0;
            if (c.d.agents.claude) c.d.agents.claude.messages += e.messageCount || 0;
          }
        }
      }
    }
    if (earliest < Infinity) {
      const since = new Date(earliest).toLocaleDateString("en-US", { month: "short", day: "numeric" });
      c.d.notes.push(`Claude Code keeps full transcripts since ${since}; earlier months come from its prompt history and /stats cache.`);
    }
  },
};
