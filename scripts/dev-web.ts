// Dev server for the page the CLI opens after `npx yearin.ai` (src/web): builds it unminified into a temp
// folder, serves it with your stats like the CLI does and reloads the browser when src/web/, src/video/ or
// src/shared/ change.
//   bun run dev:web                     → your real history for this year, at http://localhost:4174
//   bun run dev:web --demo              → made-up stats (no history needed)
//   bun run dev:web --stats stats.json  → a JSON saved with `yearin.ai --out stats.json`
//   bun run dev:web --year 2025 --port 5000
// Switch data in the browser with ?data=mine|demo|ranked|empty (ranked: demo + worldwide comparison).
import { watch, existsSync, statSync, mkdtempSync, readFileSync } from "node:fs";
import { join, extname, normalize, sep, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { buildWeb, root } from "./build.ts";
import { demoStats } from "../site/demo.ts";
import { collect, AGENT_NAMES } from "../src/cli/collect.ts";
import { buildStats } from "../src/cli/stats.ts";
import type { Stats } from "../src/shared/types.ts";

const { values } = parseArgs({
  options: {
    demo: { type: "boolean" },
    stats: { type: "string", short: "s" },
    year: { type: "string", short: "y" },
    port: { type: "string", short: "p" },
  },
});

const now = new Date();
// same rule as the CLI: in January people want last year's recap
const year = values.year ? Number(values.year) : now.getMonth() === 0 && now.getDate() < 20 ? now.getFullYear() - 1 : now.getFullYear();
const port = Number(values.port || process.env.PORT) || 4174;
const out = mkdtempSync(join(tmpdir(), "yearin.ai-web-"));

// ── data: what the CLI would inject, plus fixtures for the states that are hard to reach on one machine
const empty = (): Stats => ({ ...demoStats(year), agents: [], models: [], days: [], projects: [], global: undefined });
const ranked = (): Stats => ({
  ...demoStats(year),
  global: { total: 18_420, tokens: 0.97, cost: 0.95, prompts: 0.92, activeDays: 0.88, streak: 0.9, lines: 0.94, country: "ES", countryTotal: 1_230, countryTokens: 0.985 },
});

let mine: Promise<Stats> | null = null;
function loadMine(): Promise<Stats> {
  if (values.stats) {
    const file = resolve(values.stats);
    return Promise.resolve(JSON.parse(readFileSync(file, "utf8")) as Stats);
  }
  return (mine ??= (async () => {
    const t0 = performance.now();
    const from = new Date(year, 0, 1).getTime();
    const to = new Date(year + 1, 0, 1).getTime();
    // under Bun, src/cli/main.ts doubles as the parsing worker, like the built CLI
    const r = await collect(from, to, new URL("../src/cli/main.ts", import.meta.url), null, {});
    const s = buildStats(r.data, year, AGENT_NAMES, r.info.ms);
    console.log(`  your ${year}: ${s.agents.length} agents, ${s.totals.prompts} prompts, read in ${Math.round(performance.now() - t0)}ms`);
    return s;
  })());
}

const DATA: Record<string, () => Stats | Promise<Stats>> = { mine: loadMine, demo: () => demoStats(year), ranked, empty };
const fallback = values.demo ? "demo" : "mine";

/** like the CLI: the stats go inline in the page (escaped for <script>) and at /stats.json */
const toJSON = (s: Stats) => JSON.stringify(s).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// ── build + live reload
const clients = new Set<ReadableStreamDefaultController<string>>();
const RELOAD = `<script>new EventSource("/__reload").onmessage = (e) => e.data === "reload" ? location.reload() : console.error("[yearin.ai] build failed\\n" + e.data);</script>`;

let building: Promise<void> | null = null;
let again = false;
async function rebuild(reason: string) {
  if (building) {
    again = true;
    return;
  }
  const t0 = performance.now();
  building = buildWeb({ out, minify: false, inject: RELOAD })
    .then(() => {
      console.log(`  ${reason} → built in ${Math.round(performance.now() - t0)}ms`);
      for (const c of clients) c.enqueue("data: reload\n\n");
    })
    .catch((e) => {
      const msg = String(e?.message || e);
      console.error(`  ✗ ${msg}`);
      for (const c of clients) c.enqueue(`data: ${JSON.stringify(msg)}\n\n`);
    })
    .finally(() => {
      building = null;
      if (again) {
        again = false;
        rebuild("changes");
      }
    });
  await building;
}

await rebuild("start");
// start reading your history now so the first page load doesn't wait for it
if (fallback === "mine") loadMine().catch((e) => console.error(`  ✗ couldn't read your history: ${e?.message || e}\n    try --demo`));

let timer: ReturnType<typeof setTimeout> | undefined;
for (const dir of ["src/web", "src/video", "src/shared"]) {
  watch(join(root, dir), { recursive: true }, (_, file) => {
    clearTimeout(timer);
    timer = setTimeout(() => rebuild(`${dir}/${file}`), 60);
  });
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const noStore = { "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "cross-origin-resource-policy": "same-origin" };

Bun.serve({
  port,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  async fetch(req) {
    const url = new URL(req.url);
    const host = req.headers.get("host");
    if ((host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) ||
        (req.headers.has("origin") && req.headers.get("origin") !== "http://" + host) ||
        ["cross-site", "same-site"].includes(req.headers.get("sec-fetch-site") ?? "")) return new Response(null, { status: 403 });
    if (url.pathname === "/__reload") {
      let ctrl: ReadableStreamDefaultController<string>;
      return new Response(
        new ReadableStream<string>({
          start(c) {
            ctrl = c;
            clients.add(c);
            c.enqueue(": connected\n\n");
          },
          cancel() {
            clients.delete(ctrl);
          },
        }),
        { headers: { "content-type": "text/event-stream", ...noStore } },
      );
    }
    if (url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/stats.json") {
      const name = url.searchParams.get("data") || fallback;
      if (values.demo && name === "mine") return new Response("Restart without --demo to read local history.", { status: 403 });
      if (!Object.hasOwn(DATA, name)) return new Response(`unknown ?data=${name}; use ${Object.keys(DATA).join(", ")}`, { status: 400 });
      let json: string;
      try {
        json = toJSON(await DATA[name]());
      } catch (e: any) {
        return new Response(`couldn't load "${name}" data: ${e?.message || e}\nTry ?data=demo`, { status: 500 });
      }
      if (url.pathname === "/stats.json") return new Response(json, { headers: { "content-type": TYPES[".json"], ...noStore } });
      const html = readFileSync(join(out, "index.html"), "utf8").replace("<!--YEARIN_AI-->", () => `<script type="application/json" id="local-stats">${json}</script>`);
      return new Response(html, { headers: { "content-type": TYPES[".html"], ...noStore } });
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      return new Response("bad request", { status: 400 });
    }
    const path = normalize(join(out, decoded));
    if (decoded.includes("\0") || !path.startsWith(out + sep) || !existsSync(path) || !statSync(path).isFile()) return new Response("not found", { status: 404 });
    return new Response(Bun.file(path), { headers: { "content-type": TYPES[extname(path)] || "application/octet-stream", ...noStore } });
  },
});

const base = `http://localhost:${port}`;
console.log(`
  yearin.ai recap page (dev) → ${base}
  data: ${values.stats ? values.stats : fallback === "mine" ? `your ${year} history` : "demo"} · switch with ${base}/?data=mine|demo|ranked|empty
  watching src/web/, src/video/, src/shared/ · Ctrl+C to stop
`);
