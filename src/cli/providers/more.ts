// The rest of the agents. Each parser is defensive: unknown fields are ignored, never fatal.
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Collector, projectKey, type Usage } from "../collector.ts";
import { eachJSONL, exists, home, HOME, isInjected, num, openSQLite, readJSON, textOf, ts, walk, type FileTask } from "../fsutil.ts";
import type { Provider } from "./types.ts";

const files = (provider: string, roots: string[], test: (n: string, p: string) => boolean, from: number, depth = 6): FileTask[] => {
  const out: FileTask[] = [];
  for (const r of new Set(roots)) if (exists(r)) for (const f of walk(r, test, from, depth)) out.push({ provider, path: f.path, size: f.size, mtime: f.mtime, group: provider + ":" + f.path });
  return out;
};

const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0, reasoning = 0): Usage => ({ input, output, cacheRead, cacheWrite, reasoning });

// ─── GitHub Copilot CLI ─────────────────────────────────────────────────────────────
export const copilot: Provider = {
  id: "copilot",
  name: "Copilot CLI",
  discover: (from) => files("copilot", [home(".copilot", "session-state"), home(".copilot", "history-session-state")], (n) => n.endsWith(".jsonl"), from, 2),
  parse(file, c) {
    let session = basename(file) === "events.jsonl" ? basename(dirname(file)) : basename(file, ".jsonl");
    let project = "";
    let last = 0;
    eachJSONL(file, (e) => {
      const t = ts(e.timestamp);
      const d = e.data || {};
      if (t) last = t;
      switch (e.type) {
        case "session.start":
          if (d.sessionId) session = d.sessionId;
          if (d.context?.cwd && !d.context.cwd.includes(".copilot")) project = projectKey(d.context.gitRoot || d.context.cwd);
          else if (d.context?.repository) project = "~/" + String(d.context.repository).split("/").pop();
          c.session("copilot", session, t, project);
          break;
        case "user.message":
          if (typeof d.content === "string" && !isInjected(d.content)) c.prompt("copilot", t, d.content, { session, project });
          break;
        case "assistant.message":
          if (typeof d.content === "string") c.assistantText(d.content, t);
          c.session("copilot", session, t, project);
          break;
        case "tool.execution_start":
          c.tool("copilot", d.toolName, t, typeof d.arguments === "object" ? d.arguments : undefined);
          break;
        case "abort":
          c.interrupt(t);
          break;
        case "session.shutdown": {
          const at = last || t;
          for (const [model, m] of Object.entries<any>(d.modelMetrics || {})) {
            const u = m.usage || {};
            const cached = num(u.cacheReadTokens);
            const tokens = usage(Math.max(0, num(u.inputTokens) - cached), num(u.outputTokens), cached, num(u.cacheWriteTokens), num(u.reasoningTokens));
            c.usage("copilot", model, at, tokens, { session, project });
            // usage() counts one message; Copilot reports how many requests it made
            const n = num(m.requests?.count) - 1;
            if (n > 0 && c.in(at)) c.d.agents.copilot.messages += n;
          }
          if (d.codeChanges) c.lines(num(d.codeChanges.linesAdded), num(d.codeChanges.linesRemoved), at);
          break;
        }
      }
    }, (head) => /^\{"type":"(session\.start|user\.message|assistant\.message|tool\.execution_start|abort|session\.shutdown)"/.test(head) || !head.startsWith('{"type":"'));
  },
};

// ─── Pi coding agent (and OpenClaw-style transcripts) ────────────────────────────────
const piLike = (id: string, name: string, roots: string[]): Provider => ({
  id,
  name,
  discover: (from) => files(id, roots, (n) => n.endsWith(".jsonl"), from, 4),
  parse(file, c) {
    let session = basename(file, ".jsonl");
    let project = "";
    let model = "";
    eachJSONL(file, (e) => {
      if (e.type === "session") {
        if (e.id) session = e.id;
        if (e.cwd) project = projectKey(e.cwd);
        return;
      }
      if (e.type === "model_change") {
        model = e.modelId || e.model || model;
        return;
      }
      if (e.type !== "message" || !e.message) return;
      const m = e.message;
      const t = ts(m.timestamp ?? e.timestamp);
      if (m.role === "user") {
        const text = textOf(m.content);
        if (text && !isInjected(text)) c.prompt(id, t, text, { session, project });
      } else if (m.role === "assistant") {
        const u = m.usage || {};
        const tokens = usage(num(u.input), num(u.output), num(u.cacheRead), num(u.cacheWrite));
        if (tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite > 0) c.usage(id, m.model || model, t, tokens, { session, project, cost: num(u.cost?.total) });
        for (const b of Array.isArray(m.content) ? m.content : []) {
          if (b?.type === "toolCall") c.tool(id, b.name, t, b.arguments);
          else if (b?.type === "text") c.assistantText(String(b.text || ""), t);
        }
        if (m.stopReason === "aborted") c.interrupt(t);
      }
    });
  },
});
export const pi = piLike("pi", "Pi", [home(".pi", "agent", "sessions")]);
export const openclaw = piLike("openclaw", "OpenClaw", [home(".openclaw"), home(".clawdbot"), home(".moltbot")]);

// ─── Gemini CLI & Qwen Code (chat recordings) ────────────────────────────────────────
function geminiMessage(agent: string, c: Collector, m: any, session: string, project: string) {
  const t = ts(m.timestamp);
  const type = m.type || m.role;
  if (type === "user") {
    const text = textOf(m.content ?? m.message?.parts?.map((p: any) => ({ type: "text", text: p.text })));
    if (text && !isInjected(text)) c.prompt(agent, t, text, { session, project });
    return;
  }
  if (type !== "gemini" && type !== "assistant" && type !== "model") return;
  const tk = m.tokens || m.usageMetadata || {};
  const cached = num(tk.cached, tk.cachedContentTokenCount);
  const thoughts = num(tk.thoughts, tk.thoughtsTokenCount);
  const input = num(tk.input, tk.promptTokenCount);
  const output = num(tk.output, tk.candidatesTokenCount) + thoughts;
  if (input + output > 0) c.usage(agent, m.model || "", t, usage(Math.max(0, input - cached), output, cached, 0, thoughts), { session, project });
  for (const call of m.toolCalls || []) c.tool(agent, call.name, ts(call.timestamp) || t, call.args);
  for (const p of m.message?.parts || []) if (p.functionCall) c.tool(agent, p.functionCall.name, t, p.functionCall.args);
  const text = typeof m.content === "string" ? m.content : textOf(m.message?.parts?.map((p: any) => ({ type: "text", text: p.text || "" })));
  if (text) c.assistantText(text, t);
}

const geminiLike = (id: string, name: string, dir: string): Provider => ({
  id,
  name,
  discover: (from) =>
    files(id, [home(dir, "tmp"), home(dir, "projects")], (n, p) => (n.endsWith(".json") || n.endsWith(".jsonl")) && /[\\/]chats[\\/]/.test(p), from, 4),
  parse(file, c) {
    const projectFile = join(dirname(dirname(file)), ".project_root");
    let project = "";
    try {
      if (exists(projectFile)) project = projectKey(readFileSync(projectFile, "utf8").trim());
    } catch {}
    if (file.endsWith(".jsonl")) {
      let session = basename(file, ".jsonl");
      eachJSONL(file, (m) => {
        if (m.sessionId) session = m.sessionId;
        if (m.cwd && !project) project = projectKey(m.cwd);
        geminiMessage(id, c, m, session, project);
      });
      return;
    }
    const s = readJSON(file);
    if (!s || !Array.isArray(s.messages)) return;
    const session = s.sessionId || basename(file, ".json");
    for (const m of s.messages) geminiMessage(id, c, m, session, project);
  },
});
export const gemini = geminiLike("gemini", "Gemini CLI", ".gemini");
export const qwen = geminiLike("qwen", "Qwen Code", ".qwen");

// ─── Amp ─────────────────────────────────────────────────────────────────────────────
export const amp: Provider = {
  id: "amp",
  name: "Amp",
  discover: (from) => files("amp", [home(".local", "share", "amp", "threads")], (n) => /^T-.*\.json$/.test(n), from, 1),
  parse(file, c) {
    const th = readJSON(file);
    if (!th || !Array.isArray(th.messages)) return;
    const session = th.id || basename(file, ".json");
    const created = ts(th.created);
    const tree = th.env?.initial?.trees?.[0]?.uri;
    const project = tree ? projectKey(decodeURIComponent(String(tree).replace(/^file:\/\//, ""))) : "";
    const ledger = th.usageLedger?.events;
    for (const m of th.messages) {
      const t = ts(m.meta?.sentAt) || ts(m.usage?.timestamp) || created;
      if (m.role === "user") {
        const text = textOf(m.content);
        if (text && !isInjected(text)) c.prompt("amp", t, text, { session, project });
      } else if (m.role === "assistant") {
        const u = m.usage;
        if (u && !Array.isArray(ledger)) c.usage("amp", u.model || "", t, usage(num(u.inputTokens), num(u.outputTokens), num(u.cacheReadInputTokens), num(u.cacheCreationInputTokens)), { session, project });
        for (const b of Array.isArray(m.content) ? m.content : []) {
          if (b?.type === "tool_use") c.tool("amp", b.name, t, b.input);
          else if (b?.type === "text") c.assistantText(String(b.text || ""), t);
        }
      }
    }
    if (Array.isArray(ledger))
      for (const e of ledger) {
        const tk = e.tokens || {};
        c.usage("amp", e.model || "", ts(e.timestamp) || created, usage(num(tk.input), num(tk.output), num(tk.cacheRead), num(tk.cacheWrite)), { session, project });
      }
  },
};

// ─── Factory Droid ───────────────────────────────────────────────────────────────────
export const droid: Provider = {
  id: "droid",
  name: "Droid",
  discover: (from) => files("droid", [home(".factory", "sessions")], (n) => n.endsWith(".jsonl"), from, 2),
  parse(file, c) {
    let session = basename(file, ".jsonl");
    let project = "";
    let last = 0;
    eachJSONL(file, (e) => {
      if (e.type === "session_start") {
        if (e.id) session = e.id;
        if (e.cwd) project = projectKey(e.cwd);
        return;
      }
      if (e.type !== "message" || !e.message) return;
      const t = ts(e.timestamp);
      if (t) last = t;
      const m = e.message;
      if (m.role === "user") {
        const text = textOf(Array.isArray(m.content) ? m.content.filter((b: any) => b?.type === "text") : m.content);
        if (text && !isInjected(text)) c.prompt("droid", t, text, { session, project });
      } else if (m.role === "assistant")
        for (const b of Array.isArray(m.content) ? m.content : []) {
          if (b?.type === "tool_use") c.tool("droid", b.name, t, b.input);
          else if (b?.type === "text") c.assistantText(String(b.text || ""), t);
        }
    });
    const s = readJSON(file.replace(/\.jsonl$/, ".settings.json"));
    const u = s?.tokenUsage;
    if (u && last) c.usage("droid", s.model || "", last, usage(num(u.inputTokens), num(u.outputTokens) + num(u.thinkingTokens), num(u.cacheReadTokens), num(u.cacheCreationTokens), num(u.thinkingTokens)), { session, project });
  },
};

// ─── Kimi CLI ────────────────────────────────────────────────────────────────────────
export const kimi: Provider = {
  id: "kimi",
  name: "Kimi Code",
  discover: (from) => files("kimi", [home(".kimi", "sessions"), home(".kimi-code", "sessions")], (n) => n === "wire.jsonl", from, 5),
  parse(file, c) {
    const parts = file.split(/[\\/]/);
    const session = parts.find((p) => p.startsWith("session_"))?.slice(8) || basename(dirname(file));
    const wd = parts.find((p) => p.startsWith("wd_"));
    const project = wd ? wd.slice(3).replace(/_[0-9a-f]{8,}$/, "") : "";
    const sub = /[\\/]agents[\\/](?!main[\\/])/.test(file);
    eachJSONL(file, (e) => {
      const t = ts(e.time ?? e.timestamp ?? e.created_at);
      const msg = e.message || {};
      const p = msg.payload || {};
      // only usage.record (per turn) or the older payload.token_usage; other events repeat subagent totals
      const scope = e.usageScope ?? e.usage_scope;
      const u = e.type === "usage.record" ? (!scope || scope === "turn" ? e.usage : null) : p.token_usage;
      if (u && typeof u === "object") {
        let model = String(e.model || p.model || "kimi").replace(/^[\w-]+\//, "");
        if (!model.startsWith("kimi")) model = "kimi-" + model;
        c.usage("kimi", model, t, usage(num(u.inputOther, u.input_other), num(u.output), num(u.inputCacheRead, u.input_cache_read), num(u.inputCacheCreation, u.input_cache_creation)), { session, project, sidechain: sub });
      }
      if (e.type === "turn.prompt" && (!e.origin || e.origin.kind === "user") && !sub) {
        const text = textOf(e.input);
        if (text && !isInjected(text)) c.prompt("kimi", t, text, { session, project });
      }
      if (e.type === "context.append_loop_event" && e.event?.type === "tool.call") c.tool("kimi", e.event.name, t, e.event.args);
      if (e.type === "context.append_loop_event" && e.event?.type === "content.part" && typeof e.event.part?.text === "string") c.assistantText(e.event.part.text, t);
    });
  },
};
const safeJSON = (s: string) => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

// ─── Goose (sessions.db) ─────────────────────────────────────────────────────────────
const gooseDirs = () => [home(".local", "share", "goose", "sessions"), home("Library", "Application Support", "goose", "sessions"), home(".local", "share", "Block", "goose", "sessions"), process.env.APPDATA ? join(process.env.APPDATA, "Block", "goose", "data", "sessions") : ""].filter(Boolean);
export const goose: Provider = {
  id: "goose",
  name: "Goose",
  detect: () => gooseDirs().some((d) => exists(join(d, "sessions.db"))),
  async direct(c) {
    for (const dir of gooseDirs()) {
      const db = await openSQLite(join(dir, "sessions.db"), "Goose");
      if (!db) continue;
      try {
        const sessions = new Map<string, string>();
        for (const s of db.all("SELECT * FROM sessions")) {
          const t = ts(s.updated_at ?? s.created_at);
          const project = projectKey(s.working_dir);
          sessions.set(String(s.id), project);
          let model = "";
          try {
            model = JSON.parse(s.model_config_json || "{}").model_name || "";
          } catch {}
          const input = num(s.accumulated_input_tokens, s.input_tokens);
          const output = num(s.accumulated_output_tokens, s.output_tokens);
          if (input + output > 0) c.usage("goose", model, t, usage(input, output), { session: String(s.id), project });
        }
        for (const m of db.all("SELECT session_id, role, content_json, created_timestamp FROM messages")) {
          const t = ts(m.created_timestamp);
          const session = String(m.session_id);
          const content = safeJSON(m.content_json) || [];
          if (m.role === "user") {
            const text = textOf(content);
            if (text && !isInjected(text)) c.prompt("goose", t, text, { session, project: sessions.get(session) });
          } else
            for (const b of content) {
              if (b?.type === "toolRequest") c.tool("goose", b.toolCall?.value?.name || "tool", t, b.toolCall?.value?.arguments);
              else if (b?.type === "text") c.assistantText(String(b.text || ""), t);
            }
        }
      } finally {
        db.close();
      }
    }
  },
};

// ─── Cline, Roo Code, Kilo Code (VS Code-family extensions) ──────────────────────────
const EDITORS = ["Code", "Code - Insiders", "Cursor", "Windsurf", "VSCodium", "Trae", "Kiro", "Positron"];
const editorStorage = (ext: string) => {
  const base =
    process.platform === "darwin" ? home("Library", "Application Support") : process.platform === "win32" ? process.env.APPDATA || home("AppData", "Roaming") : process.env.XDG_CONFIG_HOME || home(".config");
  return EDITORS.map((e) => join(base, e, "User", "globalStorage", ext, "tasks"));
};
const clineLike = (id: string, name: string, ext: string, extra: string[] = []): Provider => ({
  id,
  name,
  discover: (from) => files(id, [...editorStorage(ext), ...extra], (n) => n === "ui_messages.json", from, 2),
  parse(file, c) {
    const msgs = readJSON(file);
    if (!Array.isArray(msgs)) return;
    const session = basename(dirname(file));
    const meta = readJSON(join(dirname(file), "task_metadata.json"));
    const models: { ts: number; model: string }[] = (meta?.model_usage || []).map((u: any) => ({ ts: ts(u.ts), model: u.model_id || "" }));
    const modelAt = (t: number) => {
      let m = models[0]?.model || "";
      for (const u of models) if (u.ts <= t) m = u.model;
      return m;
    };
    for (const m of msgs) {
      const t = ts(m.ts);
      if (m.say === "task" || m.say === "user_feedback") {
        if (typeof m.text === "string") c.prompt(id, t, m.text, { session });
      } else if (m.say === "api_req_started" && typeof m.text === "string") {
        const r = safeJSON(m.text);
        if (r && (r.tokensIn || r.tokensOut)) c.usage(id, modelAt(t), t, usage(num(r.tokensIn), num(r.tokensOut), num(r.cacheReads), num(r.cacheWrites)), { session, cost: num(r.cost) });
        if (r?.cancelReason === "user_cancelled") c.interrupt(t);
      } else if ((m.ask === "tool" || m.say === "tool") && typeof m.text === "string") {
        const tool = safeJSON(m.text);
        if (tool?.tool) c.tool(id, /edit|newFile|create|write/i.test(tool.tool) ? "edit" : /read/i.test(tool.tool) ? "read" : /search|list/i.test(tool.tool) ? "search" : tool.tool, t, { path: tool.path, content: tool.content ?? tool.diff });
      } else if (m.ask === "command" && typeof m.text === "string") c.tool(id, "shell", t, { command: m.text });
      else if (m.say === "text" && typeof m.text === "string") c.assistantText(m.text, t);
    }
  },
});
export const cline = clineLike("cline", "Cline", "saoudrizwan.claude-dev", [home(".cline", "data", "tasks")]);
export const roo = clineLike("roo", "Roo Code", "rooveterinaryinc.roo-cline");
export const kiloExt = clineLike("kilo-ext", "Kilo Code", "kilocode.kilo-code");

// ─── Cursor (editor state database + AI code tracking) ───────────────────────────────
const cursorDir = () =>
  process.platform === "darwin"
    ? home("Library", "Application Support", "Cursor", "User", "globalStorage")
    : process.platform === "win32"
      ? join(process.env.APPDATA || home("AppData", "Roaming"), "Cursor", "User", "globalStorage")
      : join(process.env.XDG_CONFIG_HOME || home(".config"), "Cursor", "User", "globalStorage");

export const cursor: Provider = {
  id: "cursor",
  name: "Cursor",
  detect: () => exists(join(cursorDir(), "state.vscdb")) || exists(join(home(".cursor"), "ai-tracking", "ai-code-tracking.db")),
  async direct(c) {
    const db = await openSQLite(join(cursorDir(), "state.vscdb"), "Cursor");
    if (db) {
      try {
        const composers = new Map<string, { model: string; t: number }>();
        for (const r of db.all(
          "SELECT key, json_extract(value,'$.createdAt') AS t, json_extract(value,'$.modelConfig.modelName') AS model FROM cursorDiskKV WHERE key LIKE 'composerData:%'",
        ))
          composers.set(String(r.key).slice(13), { model: r.model || "", t: ts(r.t) });
        const rows = db.all(
          "SELECT key, json_extract(value,'$.type') AS type, json_extract(value,'$.createdAt') AS t, json_extract(value,'$.tokenCount.inputTokens') AS i, json_extract(value,'$.tokenCount.outputTokens') AS o, json_extract(value,'$.toolFormerData.name') AS tool, substr(json_extract(value,'$.text'),1,3000) AS text, json_extract(value,'$.modelInfo.modelName') AS model FROM cursorDiskKV WHERE key LIKE 'bubbleId:%'",
        );
        for (const r of rows) {
          const [, composer] = String(r.key).split(":");
          const meta = composers.get(composer);
          const t = ts(r.t) || meta?.t || 0;
          if (!c.in(t)) continue;
          if (r.type === 1) {
            if (r.text) c.prompt("cursor", t, r.text, { session: composer });
          } else if (r.type === 2) {
            const model = r.model || meta?.model || "cursor";
            if (num(r.i) + num(r.o) > 0) c.usage("cursor", model, t, usage(num(r.i), num(r.o)), { session: composer });
            else c.session("cursor", composer, t);
            if (r.tool) c.tool("cursor", r.tool, t);
            if (r.text) c.assistantText(r.text, t);
          }
        }
      } finally {
        db.close();
      }
    }
    // lines Cursor itself attributes to AI (composer + tab completions)
    const track = await openSQLite(join(home(".cursor"), "ai-tracking", "ai-code-tracking.db"), "Cursor");
    if (track) {
      try {
        for (const r of track.all("SELECT fileExtension AS ext, COUNT(*) AS n FROM ai_code_hashes WHERE createdAt >= ? AND createdAt < ? GROUP BY fileExtension", c.from, c.to)) {
          c.lines(num(r.n), 0);
          if (r.ext) c.lang("x." + String(r.ext).replace(/^\./, ""), num(r.n));
        }
      } finally {
        track.close();
      }
    }
  },
};

void HOME;
