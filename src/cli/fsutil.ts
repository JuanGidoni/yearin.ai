import { readdirSync, statSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eachLine } from "./lines.ts";
import { homedir } from "node:os";

// VIBED_HOME points vibed at another home folder (tests, or reading a backup of another machine)
export const HOME = process.env.VIBED_HOME || homedir();
export const home = (...p: string[]) => join(HOME, ...p);
export const exists = (p: string) => {
  try {
    return existsSync(p);
  } catch {
    return false;
  }
};

export interface FileTask {
  provider: string;
  path: string;
  size: number;
  mtime: number;
  group: string;
}

/** Recursive walk returning files that match `test` and were modified after `since` (append-only logs). */
export function walk(root: string, test: (name: string, path: string) => boolean, since = 0, maxDepth = 8): { path: string; size: number; mtime: number }[] {
  const out: { path: string; size: number; mtime: number }[] = [];
  const rec = (dir: string, depth: number) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < maxDepth && e.name !== "node_modules" && e.name !== ".git") rec(p, depth + 1);
      } else if ((e.isFile() || e.isSymbolicLink()) && test(e.name, p)) {
        try {
          const s = statSync(p);
          if (s.mtimeMs >= since) out.push({ path: p, size: s.size, mtime: s.mtimeMs });
        } catch {}
      }
    }
  };
  rec(root, 0);
  return out;
}

export const readJSON = (p: string): any => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return undefined;
  }
};

/** Calls fn for every JSON line (streamed, bounded memory); `want` can skip lines by their first bytes. */
export function eachJSONL(path: string, fn: (o: any) => void, want: (head: string, length: number) => boolean = () => true) {
  eachLine(path, want, (text) => {
    let o;
    try {
      o = JSON.parse(text);
    } catch {
      return;
    }
    fn(o);
  });
}

export const ts = (v: unknown): number => {
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string") {
    const n = Date.parse(v);
    if (!Number.isNaN(n)) return n;
    const f = Number(v);
    if (Number.isFinite(f)) return f < 1e12 ? f * 1000 : f;
  }
  return NaN;
};

export const num = (...vals: unknown[]): number => {
  for (const v of vals) {
    const n = typeof v === "number" ? v : typeof v === "string" && v ? Number(v) : NaN;
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return 0;
};

export const textOf = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    let s = "";
    for (const b of content) {
      if (typeof b === "string") s += b;
      else if (b && (b.type === "text" || b.type === "input_text" || b.type === "output_text") && typeof b.text === "string") s += (s ? "\n" : "") + b.text;
    }
    return s;
  }
  if (content && typeof content === "object" && typeof (content as any).text === "string") return (content as any).text;
  return "";
};

/** Text injected by harnesses (not typed by the person). */
export const isInjected = (t: string) =>
  /^\s*(<(environment_context|user_instructions|system-reminder|system_instruction|INSTRUCTIONS|permissions|command-|local-command|bash-|task-notification|turn_aborted|user_shell_command|subagent|ide_|current_datetime|context|attachment)|# AGENTS\.md|# CLAUDE\.md|Caveat: |\[Request interrupted|This session is being continued|<image|\[Image #)/.test(t);

/** Things worth telling the person (e.g. data we found but could not read). */
export const NOTES = new Set<string>();

/** Opens a SQLite database read-only with node:sqlite (Node ≥ 22.5). Returns null when unavailable. */
let sqliteMod: any;
export async function openSQLite(path: string, label = "Some agent"): Promise<{ all: (sql: string, ...p: any[]) => any[]; close: () => void } | null> {
  if (!exists(path)) return null;
  if (sqliteMod === undefined) {
    try {
      const emit = process.emitWarning;
      process.emitWarning = (() => {}) as any;
      sqliteMod = await import("node:sqlite");
      process.emitWarning = emit;
    } catch {
      sqliteMod = null;
    }
  }
  if (!sqliteMod) {
    NOTES.add(`${label} history was found but needs Node 22.5 or newer to read (you have ${process.version}).`);
    return null;
  }
  try {
    const db = new sqliteMod.DatabaseSync(path, { readOnly: true });
    return {
      all: (sql, ...p) => {
        try {
          return db.prepare(sql).all(...p);
        } catch {
          return [];
        }
      },
      close: () => db.close(),
    };
  } catch {
    return null;
  }
}
