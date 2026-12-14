// The comparison API against a real SQLite database through a tiny D1 shim, with the CLI's real payload.
import { test, expect } from "bun:test";
import { testEnv } from "./d1.ts";
import worker, { clean, MIN_PEOPLE } from "../worker/index.ts";
import { payload, rankingId } from "../src/cli/share.ts";
import { round3 } from "../src/shared/known.ts";
import type { Stats } from "../src/shared/types.ts";

const { sqlite, env, rateLimit } = testEnv();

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

test("only fields used by rankings leave the machine, even with custom agents", () => {
  const s = stats(1e9, EARLY);
  s.agents.push({ ...s.agents[0], id: "acme-private" });
  const p = payload(s, "local");
  expect(Object.keys(p).sort()).toEqual(["activeDays", "agents", "archetype", "cost", "id", "lines", "prompts", "streak", "tokens", "year"]);
  expect(p.agents).toEqual([{ id: "claude", tokens: 1e9 }]);
  const c = clean({ ...p, tokens: 1234567, anchor: "a".repeat(64), version: "acme", models: s.models, tools: s.tools })!;
  expect(c.tokens).toBe(1230000);
  expect(c).not.toHaveProperty("anchor");
  expect(c).not.toHaveProperty("version");
  expect(c).not.toHaveProperty("models");
});

test("the payload carries no names, paths, prompts or identifiers", () => {
  const p = payload(stats(123456789, EARLY), "raw-install-id");
  const text = JSON.stringify(p);
  expect(text).not.toContain("raw-install-id");
  expect(p.id).toMatch(/^[0-9a-f]{64}$/);
  expect(p).not.toHaveProperty("anchor");
  expect(p.tokens).toBe(123000000); // 3 significant digits
  expect(p.lines).toBe(98800);
  for (const k of ["projects", "commands", "slash", "favoritePrompt", "notes", "country", "path", "cwd"]) expect(text).not.toContain(`"${k}"`);
  expect(round3(0.0)).toBe(0);
});

test("ranks only once enough people shared, with rounded percentiles", async () => {
  const first = (await (await post(payload(stats(5e6), "early-bird"))).json()) as any;
  expect(first.early).toBe(true);
  expect(first.tokens).toBeUndefined();
  for (let i = 0; i < MIN_PEOPLE; i++) await post(payload(stats((i + 1) * 1e6), "person-" + i));
  const me = (await (await post(payload(stats(9e9), "me"))).json()) as any;
  expect(me.total).toBe(MIN_PEOPLE + 2);
  expect(me.tokens).toBe(1);
  expect(String(me.tokens * 1000)).not.toContain(".");
});

test("only the install credential updates the same row, even with matching histories", async () => {
  const count = () => (sqlite.query("SELECT COUNT(*) AS n FROM results").get() as any).n;
  await post(payload(stats(1e8, EARLY), "laptop"));
  const n = count();
  await post(payload(stats(2e8, EARLY), "laptop")); // same id
  expect(count()).toBe(n);
  await post(payload(stats(3e8, EARLY), "laptop-after-deleting-prefs")); // new id, same history
  expect(count()).toBe(n + 1);
  expect((sqlite.query("SELECT MAX(tokens) AS t FROM results").get() as any).t).toBeGreaterThanOrEqual(3e8);
});

test("country: stored as two letters, ranked only with enough people there", async () => {
  const few = (await (await post(payload(stats(6e6), "andorra-1"), {}, { country: "AD" })).json()) as any;
  expect(few.country).toBeUndefined();
  expect(few.countryTotal).toBeUndefined();
  expect(few.countryTokens).toBeUndefined(); // one person in Andorra: no ranking
  const es = (await (await post(payload(stats(9.5e9), "madrid"), {}, { country: "ES" })).json()) as any;
  expect(es.countryTotal).toBeGreaterThanOrEqual(30);
  expect(es.countryTokens).toBe(1);
  const tor = (await (await post(payload(stats(1e6), "tor"), {}, { country: "T1" })).json()) as any;
  expect(tor.country).toBeUndefined();
  const g = (await (await worker.fetch(new Request("https://yearin.test/api/v1/global?year=2026"), env)).json()) as any;
  expect(g.countries.map((c: any) => c.id)).toEqual(["ES"]); // AD is too small to show
});

test("stores nothing identifying", async () => {
  await post(payload(stats(7e7, EARLY), "privacy-check"));
  const rows = sqlite.query("SELECT * FROM results").all() as any[];
  const dump = JSON.stringify(rows) + JSON.stringify(sqlite.query("SELECT * FROM parts").all());
  expect(dump).not.toContain("203.0.113.7");
  expect(dump).not.toContain("privacy-check");
  const id = rankingId("privacy-check");
  expect(dump).not.toContain(id); // even the client-side hash is re-keyed with the secret
  expect(Object.keys(rows[0]).sort()).toEqual(["active_days", "archetype", "cost", "country", "id", "lines", "prompts", "rid", "streak", "tokens", "year"]);
  expect(rows.every((r) => r.country === null || /^[A-Z]{2}$/.test(r.country))).toBe(true);
});

test("hostile input: injection, junk, oversized bodies, wrong methods, rate limit", async () => {
  const evil = { ...payload(stats(1e6), "x"), archetype: "whale'; DROP TABLE results; --", models: [{ id: "x'); DELETE FROM parts; --", tokens: 1 }], agents: [{ id: "<script>", tokens: 1 }] };
  expect((await post(evil)).status).toBe(200);
  expect((sqlite.query("SELECT COUNT(*) AS n FROM results").get() as any).n).toBeGreaterThan(0);
  const c = clean(evil)!;
  expect(c.archetype).toBeNull();
  expect(c.agents.size).toBe(0);
  expect((await post({ hello: 1 })).status).toBe(400);
  expect((await post({ ...payload(stats(1), "y"), year: 1999 })).status).toBe(400);
  expect((await post({ ...payload(stats(1), "y"), id: "not-a-hash" })).status).toBe(400);
  expect((await post("x".repeat(20000))).status).toBe(413);
  expect((await post(`{"x":"${"🚀".repeat(5000)}"}`)).status).toBe(413); // <16k UTF-16 chars, >16k UTF-8 bytes
  expect((await post("{}", { "content-length": "999999" })).status).toBe(413);
  expect((await post("{", {})).status).toBe(400);
  expect((await post(payload(stats(1), "z"), { "content-type": "text/plain" })).status).toBe(415);
  expect((await post(payload(stats(1), "z"), { "content-type": "application/json-evil" })).status).toBe(415);
  expect((await post(payload(stats(1), "z-case"), { "content-type": "Application/JSON; charset=utf-8" })).status).toBe(200);
  const [r1, r2] = await Promise.all([post(payload(stats(1e7), "race-id")), post(payload(stats(2e7), "race-id"))]);
  expect(r1.status).toBe(200);
  expect(r2.status).toBe(200);
  expect((await worker.fetch(new Request("https://yearin.test/api/v1/global?year=1999"), env)).status).toBe(400);
  expect((await worker.fetch(new Request("https://yearin.test/api/v1/global?year=abc"), env)).status).toBe(400);
  const get = await worker.fetch(new Request("https://yearin.test/api/v1/share"), env);
  expect(get.status).toBe(405);
  expect((await worker.fetch(new Request("https://yearin.test/api/v1/rows"), env)).status).toBe(404);
  rateLimit(true);
  expect((await post(payload(stats(1), "w"))).status).toBe(429);
  rateLimit(false);
});

test("--forget requires the local credential and removes dependent agent rows", async () => {
  const count = () => (sqlite.query("SELECT COUNT(*) AS n FROM results").get() as any).n;
  const del = (body: unknown) => worker.fetch(new Request("https://yearin.test/api/v1/share", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env);
  const days = ["2026-02-01", "2026-02-02", "2026-02-03", "2026-02-04", "2026-02-05"];
  await post(payload(stats(4e8, days), "forget-me"));
  const n = count();
  const res = (await (await del({ year: 2026, id: rankingId("forget-me") })).json()) as any;
  expect(res.deleted).toBe(1);
  expect(count()).toBe(n - 1);
  expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
  await post({ ...payload(stats(4e8, days), "forget-me-2"), anchor: "a".repeat(64) });
  const lost = (await (await del({ year: 2026, id: rankingId("a-different-id"), anchor: "a".repeat(64) })).json()) as any;
  expect(lost.deleted).toBe(0);
  expect(count()).toBe(n);
  expect((await del({ year: 2026, id: "nope" })).status).toBe(400);
  expect((await del({ year: 2999, id: rankingId("future") })).status).toBe(400);
});

test("refuses to store anything without the secret", async () => {
  const res = await worker.fetch(
    new Request("https://yearin.test/api/v1/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload(stats(1), "q")) }),
    { ...env, SALT: undefined },
  );
  expect(res.status).toBe(503);
});

test("global charts hide rare agents and titles even when the overall threshold is met", async () => {
  const p = payload(stats(1e6), "rare");
  await post({ ...p, archetype: "owl", agents: [{ id: "kilo", tokens: 1e6 }] });
  const g = (await (await worker.fetch(new Request("https://yearin.test/api/v1/global?year=2026"), env)).json()) as any;
  expect(g.people).toBeGreaterThanOrEqual(MIN_PEOPLE);
  expect(g.agents.map((a: any) => a.id)).toEqual(["claude"]);
  expect(g.titles.map((a: any) => a.id)).toEqual(["whale"]);
  expect(JSON.stringify(g)).not.toMatch(/"id":"[0-9a-f]{64}"/);
});

test("everything else is the static site", async () => {
  const res = await worker.fetch(new Request("https://yearin.test/"), env);
  expect(await res.text()).toBe("asset");
});

test("only Cloudflare's country reaches D1, never the request's location fields", async () => {
  const local = testEnv();
  const req = new Request("https://yearin.test/api/v1/share", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-ipcountry": "FR" },
    body: JSON.stringify({ ...payload(stats(1e6), "local"), country: "DE", city: "Berlin", longitude: 13.41 }),
  });
  Object.defineProperty(req, "cf", { value: { country: "PT", city: "Lisbon", latitude: "38.7" } });
  expect((await worker.fetch(req, local.env)).status).toBe(200);
  const stored = local.sqlite.query("SELECT * FROM results").get() as any;
  expect(stored.country).toBe("PT");
  expect(JSON.stringify(stored)).not.toMatch(/Berlin|Lisbon|longitude|latitude|city/);
  const totals = await worker.fetch(new Request("https://yearin.test/api/v1/global?year=2026"), local.env);
  expect(await totals.json()).toEqual({ year: 2026, early: true });
});

test("a failed agent write rolls back the entire ranking update", async () => {
  const local = testEnv();
  const submit = (tokens: number) => worker.fetch(new Request("https://yearin.test/api/v1/share", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload(stats(tokens), "same")),
  }), local.env);
  expect((await submit(100)).status).toBe(200);
  local.sqlite.exec("CREATE TRIGGER reject_update BEFORE INSERT ON parts BEGIN SELECT RAISE(ABORT, 'fixture'); END");
  expect((await submit(900)).status).toBe(503);
  expect(local.sqlite.query("SELECT tokens, value FROM results JOIN parts USING (rid)").get()).toEqual({ tokens: 100, value: 100 });
});
