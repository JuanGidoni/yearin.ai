// The comparison API against a real SQLite database through a tiny D1 shim, with the CLI's real payload.
import { test, expect, beforeAll } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import worker, { clean, MIN_PEOPLE } from "../worker/index.ts";
import { payload, ids, round3 } from "../src/cli/share.ts";
import type { Stats } from "../src/shared/types.ts";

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
  async all() {
    return { success: true, results: this.db.query(this.sql).all(...(this.args as any[])) as any[] };
  }
}
const sqlite = new Database(":memory:");
const DB = { prepare: (sql: string) => new Stmt(sqlite, sql), batch: (s: Stmt[]) => Promise.all(s.map((x) => x.all())) } as unknown as D1Database;
let limited = false;
const env = { DB, SALT: "test-salt", ASSETS: { fetch: async () => new Response("asset") }, LIMITER: { limit: async () => ({ success: !limited }) } };

const post = (body: unknown, headers: Record<string, string> = {}, cf: { country?: string } = { country: "ES" }) => {
  const req = new Request("https://yearin.test/api/v1/share", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  Object.defineProperty(req, "cf", { value: cf });
  return worker.fetch(req, env);
};

// a minimal Stats that the CLI's payload() accepts
function stats(tokens: number, days: string[] = []): Stats {
  return {
    year: 2026,
    totals: { tokens, cost: tokens / 1e6, prompts: 1234, sessions: 56, activeDays: 50, linesAdded: 98765, activeHours: 120.4, cacheRead: tokens * 0.9 } as any,
    streak: { longest: 9 } as any,
    peakHour: 15,
    avgSessionMin: 22.4,
    archetype: { id: "whale" } as any,
    agents: [{ id: "claude", tokens }] as any,
    models: [{ id: "claude-opus-5-5", tokens }] as any,
    tools: [{ name: "Shell", count: 10 }],
    languages: [{ name: "TypeScript", count: 5 }],
    hours: Array(24).fill(1),
    weekdays: Array(7).fill(1),
    days: days.map((date) => ({ date, prompts: 3, tokens: 100, messages: 1, cost: 0 })),
    words: { please: 1, thanks: 1, sorry: 0, swears: 2, absolutelyRight: 0, interrupts: 3, fix: 4, continue: 0, ultrathink: 0, why: 5 },
  } as unknown as Stats;
}
const EARLY = ["2026-01-05", "2026-01-06", "2026-01-09", "2026-01-12", "2026-01-15", "2026-01-20"];

beforeAll(() => {
  sqlite.exec(readFileSync(new URL("../worker/schema.sql", import.meta.url), "utf8"));
});

test("only well-known model, tool and language names leave the machine", () => {
  const s = stats(1e9, EARLY);
  (s as any).models = [{ id: "claude-opus-5-5", tokens: 5e8 }, { id: "acme-internal-llm-v3", tokens: 3e8 }, { id: "us.anthropic.claude-opus-5-5-20261101", tokens: 1e8 }];
  (s as any).tools = [{ name: "Shell", count: 5 }, { name: "acme_deploy_prod", count: 9 }];
  const p = payload(s, "2026.0.0", "id");
  expect(p.models.map((m) => m.id)).toEqual(["claude-opus-5-5", "other"]);
  expect(JSON.stringify(p)).not.toContain("acme");
  expect(p.tools).toEqual([{ id: "Shell", share: 100 }]);
  const c = clean({ ...p, models: [{ id: "acme-internal", tokens: 1 }], tools: [{ id: "acme_tool", share: 50 }], languages: [{ id: "Klingon", share: 50 }] })!;
  expect(c.parts.filter((x) => x[0] !== 1)).toEqual([]);
});

test("the payload carries no names, paths, prompts or identifiers", () => {
  const p = payload(stats(123456789, EARLY), "2026.0.0", "raw-install-id");
  const text = JSON.stringify(p);
  expect(text).not.toContain("raw-install-id");
  expect(p.id).toMatch(/^[0-9a-f]{64}$/);
  expect(p.anchor).toMatch(/^[0-9a-f]{64}$/);
  expect(p.tokens).toBe(123000000); // 3 significant digits
  expect(p.lines).toBe(98800);
  for (const k of ["projects", "commands", "slash", "favoritePrompt", "notes", "country", "path", "cwd"]) expect(text).not.toContain(`"${k}"`);
  expect(round3(0.0)).toBe(0);
});

test("ranks only once enough people shared, with rounded percentiles", async () => {
  const first = (await (await post(payload(stats(5e6), "2026.0.0", "early-bird"))).json()) as any;
  expect(first.early).toBe(true);
  expect(first.tokens).toBeUndefined();
  for (let i = 0; i < MIN_PEOPLE; i++) await post(payload(stats((i + 1) * 1e6), "2026.0.0", "person-" + i));
  const me = (await (await post(payload(stats(9e9), "2026.0.0", "me"))).json()) as any;
  expect(me.total).toBe(MIN_PEOPLE + 2);
  expect(me.tokens).toBe(1);
  expect(String(me.tokens * 1000)).not.toContain(".");
});

test("a re-run updates the same row, by id or by early history if the id was lost", async () => {
  const count = () => (sqlite.query("SELECT COUNT(*) AS n FROM results").get() as any).n;
  await post(payload(stats(1e8, EARLY), "2026.0.0", "laptop"));
  const n = count();
  await post(payload(stats(2e8, EARLY), "2026.0.0", "laptop")); // same id
  expect(count()).toBe(n);
  await post(payload(stats(3e8, EARLY), "2026.0.0", "laptop-after-deleting-prefs")); // new id, same history
  expect(count()).toBe(n);
  expect((sqlite.query("SELECT MAX(tokens) AS t FROM results").get() as any).t).toBeGreaterThanOrEqual(3e8);
});

test("country: stored as two letters, ranked only with enough people there", async () => {
  const few = (await (await post(payload(stats(6e6), "2026.0.0", "andorra-1"), {}, { country: "AD" })).json()) as any;
  expect(few.country).toBe("AD");
  expect(few.countryTokens).toBeUndefined(); // one person in Andorra: no ranking
  const es = (await (await post(payload(stats(9.5e9), "2026.0.0", "madrid"), {}, { country: "ES" })).json()) as any;
  expect(es.countryTotal).toBeGreaterThanOrEqual(30);
  expect(es.countryTokens).toBe(1);
  const tor = (await (await post(payload(stats(1e6), "2026.0.0", "tor"), {}, { country: "T1" })).json()) as any;
  expect(tor.country).toBeUndefined();
  const g = (await (await worker.fetch(new Request("https://yearin.test/api/v1/global?year=2026"), env)).json()) as any;
  expect(g.countries.map((c: any) => c.id)).toEqual(["ES"]); // AD is too small to show
});

test("stores nothing identifying", async () => {
  await post(payload(stats(7e7, EARLY), "2026.0.0", "privacy-check"));
  const rows = sqlite.query("SELECT * FROM results").all() as any[];
  const dump = JSON.stringify(rows) + JSON.stringify(sqlite.query("SELECT * FROM parts").all());
  expect(dump).not.toContain("203.0.113.7");
  expect(dump).not.toContain("privacy-check");
  const { id } = ids(stats(1, EARLY), "privacy-check");
  expect(dump).not.toContain(id); // even the client-side hash is re-keyed with the secret
  expect(rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.day))).toBe(true);
  expect(rows.every((r) => r.country === null || /^[A-Z]{2}$/.test(r.country))).toBe(true);
});

test("hostile input: injection, junk, oversized bodies, wrong methods, rate limit", async () => {
  const evil = { ...payload(stats(1e6), "2026.0.0", "x"), archetype: "whale'; DROP TABLE results; --", models: [{ id: "x'); DELETE FROM parts; --", tokens: 1 }], agents: [{ id: "<script>", tokens: 1 }] };
  expect((await post(evil)).status).toBe(200);
  expect((sqlite.query("SELECT COUNT(*) AS n FROM results").get() as any).n).toBeGreaterThan(0);
  const c = clean(evil)!;
  expect(c.archetype).toBeNull();
  expect(c.parts.length).toBe(2); // only the valid tool and language survived
  expect((await post({ hello: 1 })).status).toBe(400);
  expect((await post({ ...payload(stats(1), "v", "y"), year: 1999 })).status).toBe(400);
  expect((await post({ ...payload(stats(1), "v", "y"), id: "not-a-hash" })).status).toBe(400);
  expect((await post("x".repeat(20000))).status).toBe(413);
  expect((await post(`{"x":"${"🚀".repeat(5000)}"}`)).status).toBe(413); // <16k UTF-16 chars, >16k UTF-8 bytes
  expect((await post("{}", { "content-length": "999999" })).status).toBe(413);
  expect((await post("{", {})).status).toBe(400);
  expect((await post(payload(stats(1), "v", "z"), { "content-type": "text/plain" })).status).toBe(415);
  expect((await post(payload(stats(1), "v", "z"), { "content-type": "application/json-evil" })).status).toBe(415);
  expect((await post(payload(stats(1), "v", "z-case"), { "content-type": "Application/JSON; charset=utf-8" })).status).toBe(200);
  const [r1, r2] = await Promise.all([post(payload(stats(1e7), "v", "race-id")), post(payload(stats(2e7), "v", "race-id"))]);
  expect(r1.status).toBe(200);
  expect(r2.status).toBe(200);
  expect((await worker.fetch(new Request("https://yearin.test/api/v1/global?year=1999"), env)).status).toBe(400);
  expect((await worker.fetch(new Request("https://yearin.test/api/v1/global?year=abc"), env)).status).toBe(400);
  const get = await worker.fetch(new Request("https://yearin.test/api/v1/share"), env);
  expect(get.status).toBe(405);
  expect((await worker.fetch(new Request("https://yearin.test/api/v1/rows"), env)).status).toBe(404);
  limited = true;
  expect((await post(payload(stats(1), "v", "w"))).status).toBe(429);
  limited = false;
});

test("--forget deletes the entry by id, or by early history when the id is gone", async () => {
  const count = () => (sqlite.query("SELECT COUNT(*) AS n FROM results").get() as any).n;
  const del = (body: unknown) => worker.fetch(new Request("https://yearin.test/api/v1/share", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env);
  const days = ["2026-02-01", "2026-02-02", "2026-02-03", "2026-02-04", "2026-02-05"];
  await post(payload(stats(4e8, days), "2026.0.0", "forget-me"));
  const n = count();
  const res = (await (await del({ year: 2026, ...ids(stats(1, days), "forget-me") })).json()) as any;
  expect(res.deleted).toBe(1);
  expect(count()).toBe(n - 1);
  await post(payload(stats(4e8, days), "2026.0.0", "forget-me-2"));
  const lost = (await (await del({ year: 2026, ...ids(stats(1, days), "a-different-id") })).json()) as any;
  expect(lost.deleted).toBe(1); // matched by history
  expect((await del({ year: 2026, id: "nope" })).status).toBe(400);
  expect((await del({ year: 2999, ...ids(stats(1), "future") })).status).toBe(400);
});

test("refuses to store anything without the secret", async () => {
  const res = await worker.fetch(
    new Request("https://yearin.test/api/v1/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload(stats(1), "v", "q")) }),
    { ...env, SALT: undefined },
  );
  expect(res.status).toBe(503);
});

test("global numbers are aggregates only", async () => {
  const g = (await (await worker.fetch(new Request("https://yearin.test/api/v1/global?year=2026"), env)).json()) as any;
  expect(g.people).toBeGreaterThanOrEqual(MIN_PEOPLE);
  expect(Array.isArray(g.agents)).toBe(true);
  expect(JSON.stringify(g)).not.toMatch(/"id":"[0-9a-f]{64}"/);
});

test("everything else is the static site", async () => {
  const res = await worker.fetch(new Request("https://yearin.test/"), env);
  expect(await res.text()).toBe("asset");
});

test("public recaps are opt-in snapshots with a separate edit key and a revocable OG image", async () => {
  const { demoStats } = await import("../site/demo.ts");
  const { publicStats } = await import("../src/shared/recap.ts");
  const s = demoStats();
  s.agents[0].name = "private-company";
  s.archetype.line = "confidential";
  s.tools.push({ name: "secret-tool", count: 10 });
  s.notes = ["</script><script>stolen()</script>"];
  s.global = { total: 250, country: "ES" };
  const clean = publicStats(s)!;
  expect(publicStats(clean)).toEqual(clean);
  expect(clean.totals.tokens).toBe(s.totals.tokens);
  expect(clean.totals.cost).toBe(0);
  expect(clean.agents[0].name).toBe("Claude Code");
  const sensitive = /private-company|confidential|secret-tool|side-project|ship it|stolen|claude-opus|country|git status/;
  expect(JSON.stringify(clean)).not.toMatch(sensitive);
  const uuid = crypto.randomUUID();
  const api = "https://yearin.test/api/v1/recaps/" + uuid;
  const page = "https://yearin.test/r/" + uuid;
  const key = "a".repeat(64), other = "b".repeat(64);
  const write = (method: string, token: string, value?: unknown) => worker.fetch(new Request(api, {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(value),
  }), env);
  const read = (url = page) => worker.fetch(new Request(url), env);
  expect((await read()).status).toBe(404);
  expect((await read("https://yearin.test/r/invalid")).status).toBe(404);
  expect((await write("PUT", "", s)).status).toBe(401);
  expect((await write("PUT", key, {})).status).toBe(400);
  expect((await write("PUT", key, { ...s, notes: ["x".repeat(70000)] })).status).toBe(413);
  expect((await write("PUT", key, s)).status).toBe(200);
  expect((await write("PUT", other, s)).status).toBe(403);
  expect((await write("DELETE", other)).status).toBe(403);
  const html = await (await read()).text();
  expect(html).toContain("My 2026 in AI");
  expect(html).toContain("The Diplomat");
  expect(html).not.toContain(key);
  expect(html).not.toMatch(sensitive);
  const og = /property="og:image" content="([^"]+)"/.exec(html)![1];
  expect(og.startsWith(page + "/og.png?v=")).toBe(true);
  const image = await read(og);
  expect(image.headers.get("content-type")).toBe("image/png");
  const png = new DataView(await image.arrayBuffer());
  expect([png.getUint32(0), png.getUint32(16), png.getUint32(20)]).toEqual([0x89504e47, 1200, 630]);
  s.totals.tokens = 98000000;
  expect((await write("PUT", key, s)).status).toBe(200);
  const updated = await (await read()).text();
  expect(updated).toContain("98M tokens");
  expect(updated).not.toContain(og);
  expect((await write("DELETE", key)).status).toBe(200);
  expect((await read()).status).toBe(404);
  expect((await read(og)).status).toBe(404);
});

test("the CLI retains edit access locally and sends only the public fields", async () => {
  const { publishRecap } = await import("../src/cli/publish.ts");
  const { demoStats } = await import("../site/demo.ts");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "recap-test-"));
  const old = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = dir;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: req => worker.fetch(req, env) });
  const api = server.url.origin;
  try {
    const s = demoStats();
    const link = await publishRecap(s.year, s, api);
    expect(link).toMatch(/\/r\/[a-f0-9-]{36}$/);
    expect((await fetch(link)).status).toBe(200);
    expect(await publishRecap(s.year, s, api)).toBe(link);
    const previous = await publishRecap(2025, demoStats(2025), api);
    expect(previous).not.toBe(link);
    await publishRecap(s.year, undefined, api);
    expect((await fetch(link)).status).toBe(404);
    expect((await fetch(previous)).status).toBe(200);
    await publishRecap(2025, undefined, api);
    expect(await publishRecap(s.year, s, api)).not.toBe(link);
    await publishRecap(s.year, undefined, api);
  } finally {
    server.stop(true);
    if (old === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = old;
    rmSync(dir, { recursive: true, force: true });
  }
});
