// Public recaps: the Worker's pages and OG images, and the CLI's publish flow, against their own database.
import { test, expect } from "bun:test";
import worker from "../worker/index.ts";
import { testEnv } from "./d1.ts";

const { env, sqlite } = testEnv();

test("public recaps are opt-in snapshots with a separate edit key and a revocable OG image", async () => {
  const { demoStats } = await import("../site/demo.ts");
  const { publicStats, recapId } = await import("../src/shared/recap.ts");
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
  const uuid = await recapId("a".repeat(64));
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
  const stored = sqlite.query("SELECT stats FROM recaps WHERE uuid = ?").get(uuid) as { stats: string };
  expect(stored.stats).not.toMatch(sensitive);
  expect(stored.stats).not.toMatch(/"(models|words|projects|commands|cost|favoritePrompt|notes)"/);
  expect((await write("PUT", other, s)).status).toBe(403);
  expect((await worker.fetch(new Request(api, { method: "DELETE" }), env)).status).toBe(401);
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
  expect(await (await read(og)).arrayBuffer()).toEqual(png.buffer);
  s.totals.tokens = 98000000;
  expect((await write("PUT", key, s)).status).toBe(200);
  const updated = await (await read()).text();
  expect(updated).toContain("98M tokens");
  expect(updated).not.toContain(og);
  expect(await (await read(og)).arrayBuffer()).not.toEqual(png.buffer);
  expect((await write("DELETE", key)).status).toBe(200);
  expect((await read()).status).toBe(404);
  expect((await read(og)).status).toBe(404);
  expect((await write("PUT", other, s)).status).toBe(403);
  expect((await read()).status).toBe(404);
});

test("the CLI retains edit access locally and sends only the public fields", async () => {
  const { publishRecap } = await import("../src/cli/publish.ts");
  const { demoStats } = await import("../site/demo.ts");
  const { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } = await import("node:fs");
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

    // A second profile knows the public URL and has its own valid key for the same year.
    const second = join(dir, "second");
    process.env.XDG_CONFIG_HOME = second;
    await expect(publishRecap(s.year, undefined, api)).rejects.toThrow("No edit key");
    const otherLink = await publishRecap(s.year, s, api);
    const folder = join(second, "yearin.ai");
    const file = join(folder, readdirSync(folder)[0]);
    const original = readFileSync(file, "utf8");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(original), uuid: link.split("/").pop() }));
    await expect(publishRecap(s.year, undefined, api)).rejects.toThrow("rejected this edit key");
    expect((await fetch(link)).status).toBe(200);
    expect((await fetch(link + "/og.png")).status).toBe(200);
    writeFileSync(file, original);
    await publishRecap(s.year, undefined, api);
    expect((await fetch(otherLink)).status).toBe(404);
    expect((await fetch(link)).status).toBe(200);
    process.env.XDG_CONFIG_HOME = dir;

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
