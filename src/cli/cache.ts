// Per-file cache of parsed results. Agent logs only grow, so a file with the same size and mtime gives the
// same numbers: on the next run only new or changed files are read. Aggregates only, stored locally.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { home } from "./fsutil.ts";
import type { Data } from "./collector.ts";

const FORMAT = 1;
type Entry = [size: number, mtime: number, data: Data];

function dir() {
  if (process.env.VIBED_CACHE_DIR) return process.env.VIBED_CACHE_DIR;
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA || home("AppData", "Local"), "vibed", "cache");
  return join(process.env.XDG_CACHE_HOME || home(".cache"), "vibed");
}

export class FileCache {
  private file: string;
  private old: Record<string, Entry> = {};
  private next: Record<string, Entry> = {};
  constructor(
    private version: string,
    private from: number,
    private to: number,
  ) {
    this.file = join(dir(), `${new Date(from).getFullYear()}.json`);
    try {
      const raw = JSON.parse(readFileSync(this.file, "utf8"));
      if (raw.format === FORMAT && raw.version === version && raw.from === from && raw.to === to) this.old = raw.files || {};
    } catch {}
  }
  get(path: string, size: number, mtime: number): Data | null {
    const e = this.old[path];
    if (!e || e[0] !== size || e[1] !== mtime) return null;
    this.next[path] = e;
    return e[2];
  }
  set(path: string, size: number, mtime: number, data: Data) {
    this.next[path] = [size, mtime, data];
  }
  save() {
    try {
      mkdirSync(dir(), { recursive: true });
      const tmp = this.file + "." + process.pid;
      writeFileSync(tmp, JSON.stringify({ format: FORMAT, version: this.version, from: this.from, to: this.to, files: this.next }));
      renameSync(tmp, this.file);
    } catch {}
  }
}
