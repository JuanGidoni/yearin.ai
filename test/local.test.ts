import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/cli/server.ts";
import { writeAtomicJSON } from "../src/cli/fsutil.ts";
import { eachLine } from "../src/cli/lines.ts";
import { apiOrigin } from "../src/cli/share.ts";
import { demoStats } from "../site/demo.ts";

test("private recap and stats need the per-run key even on loopback", async () => {
  const dir = mkdtempSync(join(tmpdir(), "yearin-local-"));
  writeFileSync(join(dir, "index.html"), "<!--YEARIN_AI-->");
  writeFileSync(join(dir, "app.js"), "export {}");
  const stats = demoStats();
  stats.notes = ["A </script> marker"];
  const { url, server } = await startServer(stats, 0, dir);
  try {
    const local = new URL(url);
    local.hostname = "127.0.0.1";
    for (const path of ["/", "/index.html", "/stats.json", "/?key=wrong"]) {
      expect((await fetch(new URL(path, local))).status).toBe(403);
    }
    expect((await fetch(new URL("/app.js", local))).status).toBe(200);
    expect((await fetch(local, { headers: { origin: "https://different.test" } })).status).toBe(403);
    expect((await fetch(local, { method: "POST" })).status).toBe(405);
    const page = await fetch(local);
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await page.text();
    expect(html).toContain('type="application/json"');
    expect(html).not.toContain(stats.notes[0]);
    local.pathname = "/stats.json";
    const json = await fetch(local);
    expect(json.headers.get("cache-control")).toBe("no-store");
    expect((await json.json() as typeof stats).notes).toEqual(stats.notes);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sharing accepts HTTPS origins and local development only", () => {
  expect(apiOrigin("https://yearin.ai/")).toBe("https://yearin.ai");
  expect(apiOrigin("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
  for (const url of ["https://user@example.test", "http://example.test", "https://example.test/path", "file:///"]) {
    expect(() => apiOrigin(url)).toThrow();
  }
});

test("an existing output becomes private and skipped lines across chunks do not affect UTF-8", () => {
  const dir = mkdtempSync(join(tmpdir(), "yearin-lines-"));
  try {
    const file = join(dir, "test.jsonl");
    const size = 1 << 20;
    const kept = "keep:" + "é".repeat(size);
    writeFileSync(file, "x".repeat(size - 4) + "\nskip:" + "x".repeat(size) + "\n" + kept + "\nkeep:end", { mode: 0o644 });
    const lines: string[] = [];
    eachLine(file, head => head.startsWith("keep:"), text => lines.push(text));
    expect(lines).toEqual([kept, "keep:end"]);
    expect(writeAtomicJSON(file, { ok: true })).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ok: true });
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
