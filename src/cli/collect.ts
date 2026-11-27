import { Worker } from "node:worker_threads";
import { availableParallelism, cpus } from "node:os";
import { Collector, merge, emptyData, type Data } from "./collector.ts";
import { NOTES, type FileTask } from "./fsutil.ts";
import type { FileCache } from "./cache.ts";
import type { Provider } from "./providers/types.ts";
import { claude } from "./providers/claude.ts";
import { codex } from "./providers/codex.ts";
import { opencode, kilo } from "./providers/opencode.ts";
import { amp, cline, copilot, cursor, droid, gemini, goose, kiloExt, kimi, openclaw, pi, qwen, roo } from "./providers/more.ts";

export const PROVIDERS: Provider[] = [claude, codex, gemini, opencode, copilot, cursor, amp, droid, qwen, kimi, pi, goose, cline, roo, kilo, kiloExt, openclaw];
export const AGENT_NAMES: Record<string, string> = Object.fromEntries(PROVIDERS.map((p) => [p.id, p.name]));
const byId = new Map(PROVIDERS.map((p) => [p.id, p]));

/** Parses files one by one (inside a worker or inline): one result per file, so each can be cached. */
export function parseFiles(tasks: { provider: string; path: string }[], from: number, to: number): [string, Data][] {
  const out: [string, Data][] = [];
  const states = new Map<string, any>();
  for (const t of tasks) {
    const p = byId.get(t.provider);
    if (!p?.parse) continue;
    let st = states.get(p.id);
    if (st === undefined) states.set(p.id, (st = p.state?.() ?? null));
    const c = new Collector(from, to);
    try {
      p.parse(t.path, c, st);
    } catch {}
    out.push([t.path, c.finish()]);
  }
  return out;
}

export interface CollectInfo {
  files: number;
  bytes: number;
  workers: number;
  ms: number;
  cached: number;
}

const DEBUG = !!process.env.VIBED_DEBUG;
const mark = (label: string, t0: number) => DEBUG && console.error(`  ${label.padEnd(22)} ${(performance.now() - t0).toFixed(0)}ms`);

export async function collect(from: number, to: number, workerURL: URL | null, cache: FileCache | null = null): Promise<{ data: Data; info: CollectInfo }> {
  const start = performance.now();
  const all: FileTask[] = [];
  for (const p of PROVIDERS) {
    try {
      if (p.discover) all.push(...p.discover(from));
    } catch {}
  }
  mark("discover", start);
  // unchanged files come from the cache; only new or grown logs are read
  const data = emptyData();
  const tasks: FileTask[] = [];
  for (const t of all) {
    const hit = cache?.get(t.path, t.size, t.mtime);
    if (hit) merge(data, hit);
    else tasks.push(t);
  }
  const meta = new Map(tasks.map((t) => [t.path, t]));
  const take = (results: [string, Data][]) => {
    for (const [path, d] of results) {
      merge(data, d);
      const t = meta.get(path);
      if (t && cache) cache.set(path, t.size, t.mtime, d);
    }
  };
  mark(`cache (${all.length - tasks.length} hits)`, start);
  const groups = new Map<string, { tasks: FileTask[]; size: number }>();
  for (const t of tasks) {
    let g = groups.get(t.group);
    if (!g) groups.set(t.group, (g = { tasks: [], size: 0 }));
    g.tasks.push(t);
    g.size += t.size;
  }
  const bytes = tasks.reduce((a, t) => a + t.size, 0);
  const cores = typeof availableParallelism === "function" ? availableParallelism() : cpus().length;
  const max = Number(process.env.VIBED_WORKERS) || 8;
  const n = workerURL && bytes > 48e6 ? Math.max(1, Math.min(cores - 1, max, groups.size)) : 0;

  const jobs: Promise<void>[] = [];
  if (n === 0) {
    take(parseFiles(tasks, from, to));
  } else {
    // largest groups first into the lightest bin
    const bins = Array.from({ length: n }, () => ({ tasks: [] as FileTask[], size: 0 }));
    for (const g of [...groups.values()].sort((a, b) => b.size - a.size)) {
      const bin = bins.reduce((a, b) => (b.size < a.size ? b : a));
      bin.tasks.push(...g.tasks);
      bin.size += g.size;
    }
    for (const bin of bins) {
      if (!bin.tasks.length) continue;
      const files = bin.tasks.map((t) => ({ provider: t.provider, path: t.path }));
      jobs.push(
        new Promise<void>((resolve) => {
          // a small young generation keeps each worker's heap tight: it only holds counters between lines
          const young = Number(process.env.VIBED_YOUNG) || 4;
          const w = new Worker(workerURL!, { workerData: { vibed: true, files, from, to }, ...(young ? { resourceLimits: { maxYoungGenerationSizeMb: young } } : {}) });
          const t0 = performance.now();
          w.once("message", (d: [string, Data][]) => {
            mark(`worker ${(bin.size / 1e6).toFixed(0)}MB`, t0);
            take(d);
            resolve();
            w.terminate();
          });
          w.once("error", () => {
            take(parseFiles(files, from, to));
            resolve();
          });
        }),
      );
    }
  }
  // SQLite / small stores on the main thread while workers chew through logs
  const direct = new Collector(from, to);
  for (const p of PROVIDERS) {
    if (!p.direct) continue;
    const t0 = performance.now();
    try {
      await p.direct(direct);
    } catch {}
    mark("direct " + p.id, t0);
  }
  await Promise.all(jobs);
  merge(data, direct.finish());
  const post = new Collector(from, to);
  for (const p of PROVIDERS) {
    if (!p.post) continue;
    const t0 = performance.now();
    try {
      await p.post(post, data);
    } catch {}
    mark("post " + p.id, t0);
  }
  merge(data, post.finish());
  data.notes.push(...NOTES);
  const allBytes = all.reduce((a, t) => a + t.size, 0);
  return { data, info: { files: all.length, bytes: allBytes, workers: n, ms: performance.now() - start, cached: all.length - tasks.length } };
}
