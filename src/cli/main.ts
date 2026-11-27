import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join, extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { collect, parseFiles, AGENT_NAMES } from "./collect.ts";
import { FileCache } from "./cache.ts";
import { buildStats } from "./stats.ts";
import { compact, money, int, hour12, duration } from "../shared/format.ts";
import type { Stats } from "../shared/types.ts";

declare const VIBED_VERSION: string;
const VERSION = typeof VIBED_VERSION === "string" ? VIBED_VERSION : "dev";


const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const esc = (code: string) => (s: string | number) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const dim = esc("2");
const bold = esc("1");
const gray = esc("90");

// "vibed" in a 3×5 pixel font, drawn with half blocks (two pixel rows per terminal row)
const GLYPHS: Record<string, string[]> = {
  v: ["1.1", "1.1", "1.1", "1.1", ".1."],
  i: ["111", ".1.", ".1.", ".1.", "111"],
  b: ["11.", "1.1", "11.", "1.1", "11."],
  e: ["111", "1..", "11.", "1..", "111"],
  d: ["11.", "1.1", "1.1", "1.1", "11."],
};
function logo() {
  const rows = [0, 1, 2, 3, 4, 5].map((r) => [..."vibed"].map((ch) => (GLYPHS[ch][r] || "...") + ".").join(""));
  const out: string[] = [];
  for (let r = 0; r < 6; r += 2) {
    let line = "";
    for (let x = 0; x < rows[r].length; x++) {
      const top = rows[r][x] === "1", bot = rows[r + 1][x] === "1";
      line += top && bot ? "█" : top ? "▀" : bot ? "▄" : " ";
    }
    out.push("  " + line);
  }
  return out.join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: "string", short: "y" },
      port: { type: "string", short: "p" },
      "no-open": { type: "boolean" },
      "no-cache": { type: "boolean" },
      json: { type: "boolean" },
      out: { type: "string", short: "o" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
    allowPositionals: true,
  });
  if (values.version) return console.log(VERSION);
  if (values.help) {
    console.log(`
${logo()}

  ${bold("npx vibed")}            your year with AI coding agents
  ${gray("--year, -y <yyyy>")}    another year (default: this one)
  ${gray("--json")}               print the stats as JSON and exit
  ${gray("--out, -o <file>")}     save the stats JSON to a file
  ${gray("--no-open")}            don't open the browser
  ${gray("--no-cache")}           re-read every log (normally unchanged files are skipped)
  ${gray("--port, -p <n>")}       local port (default 2026)

  Everything runs on your machine. Nothing is uploaded.
`);
    return;
  }

  const now = new Date();
  // in January people want last year's recap
  const year = values.year ? Number(values.year) : now.getMonth() === 0 && now.getDate() < 20 ? now.getFullYear() - 1 : now.getFullYear();
  const from = new Date(year, 0, 1).getTime();
  const to = new Date(year + 1, 0, 1).getTime();

  const quiet = values.json;
  if (!quiet) process.stdout.write(`\n${logo()}\n\n  ${dim(`your ${year} with AI agents`)}\n\n`);
  const spin = quiet ? null : spinner("Reading your agents' local history");
  const selfURL = new URL(import.meta.url);
  // the cache is keyed by version: a new vibed re-reads everything once
  const cache = values["no-cache"] || VERSION === "dev" ? null : new FileCache(VERSION, from, to);
  const { data, info } = await collect(from, to, selfURL.pathname.endsWith(".ts") && !("Bun" in globalThis) ? null : selfURL, cache);
  const stats = buildStats(data, year, AGENT_NAMES, info.ms);
  spin?.stop();
  // written after the summary is on screen; never in the way
  if (cache) setImmediate(() => cache.save());

  if (values.out) writeFileSync(values.out, JSON.stringify(stats, null, 2));
  if (values.json) {
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }
  printSummary(stats, info);
  if (!stats.agents.length) {
    console.log(`  ${dim("No AI agent history found for " + year + ".")}\n  ${dim("Supported: " + Object.values(AGENT_NAMES).join(", "))}\n`);
    return;
  }
  await serve(stats, values.port ? Number(values.port) : 2026, !values["no-open"]);
}

function spinner(label: string) {
  if (!tty) {
    console.log("  " + label + "…");
    return { stop() {} };
  }
  const frames = ["▖", "▘", "▝", "▗"];
  let i = 0;
  const t0 = Date.now();
  const id = setInterval(() => process.stdout.write(`\r  ${frames[i++ % 4]} ${dim(label)} ${gray(((Date.now() - t0) / 1000).toFixed(1) + "s")}`), 80);
  return {
    stop() {
      clearInterval(id);
      process.stdout.write("\r\x1b[2K");
    },
  };
}

function printSummary(s: Stats, info: { files: number; bytes: number; ms: number; cached: number }) {
  const t = s.totals;
  const pad = (x: string, n: number) => x + " ".repeat(Math.max(0, n - x.length));
  console.log(gray(`  ${int(info.files)} files · ${(info.bytes / 1e9).toFixed(1)} GB in ${(info.ms / 1000).toFixed(2)}s${info.cached ? ` · ${int(info.cached)} unchanged since last run` : ""}\n`));
  for (const a of s.agents.slice(0, 8)) {
    console.log(`  ${pad(a.name, 14)} ${pad(compact(a.tokens) + " tokens", 16)} ${gray(int(a.prompts) + " prompts")}`);
  }
  if (!s.agents.length) return;
  console.log("");
  const row = (label: string, value: string) => console.log(`  ${gray(pad(label, 14))} ${bold(value)}`);
  row("tokens", compact(t.tokens));
  if (t.cost > 0) row("api value", money(t.cost));
  row("prompts", int(t.prompts));
  row("active days", `${t.activeDays}${s.streak.longest > 1 ? gray(`  · ${s.streak.longest}-day streak`) : ""}`);
  if (s.peakHour >= 0) row("peak hour", hour12(s.peakHour));
  if (s.models[0]) row("top model", s.models[0].name);
  if (s.longestSession) row("longest run", duration(s.longestSession.ms));
  console.log(`\n  ${dim("You are")} ${bold(s.archetype.title)}\n`);
  for (const n of s.notes) if (n.includes("needs Node")) console.log(gray(`  ! ${n}`));
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function webDir() {
  const here = fileURLToPath(new URL(".", import.meta.url));
  for (const d of [join(here, "web"), join(here, "..", "..", "dist", "web")]) if (existsSync(join(d, "index.html"))) return d;
  throw new Error("vibed: web assets not found. Run `bun run build` first.");
}

async function serve(stats: Stats, port: number, open: boolean) {
  const dir = webDir();
  const json = JSON.stringify(stats).replace(/</g, "\\u003c");
  const html = readFileSync(join(dir, "index.html"), "utf8").replace("<!--VIBED-->", `<script>window.__VIBED__=${json}</script>`);
  let last = Date.now();
  const server = createServer((req, res) => {
    last = Date.now();
    const url = new URL(req.url || "/", "http://x");
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-store" });
      return res.end(html);
    }
    if (url.pathname === "/stats.json") {
      res.writeHead(200, { "content-type": MIME[".json"], "cache-control": "no-store" });
      return res.end(json);
    }
    const file = normalize(join(dir, decodeURIComponent(url.pathname)));
    if (!file.startsWith(dir + sep) || !existsSync(file)) {
      res.writeHead(404);
      return res.end("not found");
    }
    // fonts never change; scripts may change between vibed versions served on the same port
    const immutable = extname(file) === ".woff2" || /-[a-z0-9]{8}\.js$/.test(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" });
    res.end(readFileSync(file));
  });
  const listen = (p: number) =>
    new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(p, "127.0.0.1", () => resolve((server.address() as any).port));
    });
  let bound = 0;
  for (const p of [port, port + 1, port + 2, port + 3, 0]) {
    try {
      bound = await listen(p);
      break;
    } catch {}
  }
  const url = `http://localhost:${bound}`;
  console.log(`  ${bold("→")} Your recap and video: ${bold(url)}`);
  console.log(gray(`    100% local · press Ctrl+C to stop\n`));
  if (open) openBrowser(url);
  // shut down after an hour without requests
  setInterval(() => Date.now() - last > 3600_000 && process.exit(0), 60_000).unref();
  await new Promise(() => {});
}

function openBrowser(url: string) {
  const [cmd, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).unref();
  } catch {}
}

// entry last: everything above is initialized before main() runs
if (!isMainThread && workerData?.vibed) {
  parentPort!.postMessage(parseFiles(workerData.files, workerData.from, workerData.to));
} else {
  main().catch((e) => {
    console.error(e?.stack || e);
    process.exit(1);
  });
}
