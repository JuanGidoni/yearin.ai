// A real SQLite database behind a tiny D1 shim, and the env the Worker expects. Each test file gets its own.
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";

class Stmt {
  constructor(private db: Database, private sql: string, private args: unknown[] = []) {}
  bind(...args: unknown[]) {
    return new Stmt(this.db, this.sql, args);
  }
  async first<T>() {
    return ((this.db.query(this.sql).get(...(this.args as any[])) as T) ?? null) as T | null;
  }
  async run() {
    this.db.query(this.sql).run(...(this.args as any[]));
    return { success: true };
  }
  all() {
    return { success: true, results: this.db.query(this.sql).all(...(this.args as any[])) as any[] };
  }
}
export function testEnv() {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  sqlite.exec(readFileSync(new URL("../worker/schema.sql", import.meta.url), "utf8"));
  const DB = { prepare: (sql: string) => new Stmt(sqlite, sql), batch: async (s: Stmt[]) => sqlite.transaction(() => s.map(x => x.all()))() } as unknown as D1Database;
  let limited = false;
  const env = { DB, SALT: "test-salt", ASSETS: { fetch: async () => new Response("asset") }, LIMITER: { limit: async () => ({ success: !limited }) } };
  /** turns the rate limiter on or off */
  const rateLimit = (on: boolean) => {
    limited = on;
  };
  return { sqlite, env, rateLimit };
}
