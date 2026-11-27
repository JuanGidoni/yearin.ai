import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join, extname, normalize, sep } from "node:path";
import { release } from "node:os";
import { fileURLToPath } from "node:url";
import { collect, discover, parseFiles, AGENT_NAMES, type CollectInfo } from "./collect.ts";
import { FileCache } from "./cache.ts";
import { buildStats } from "./stats.ts";
import { API, compare, forget, ids, payload, prefs, savePrefs } from "./share.ts";
import { randomUUID } from "node:crypto";
import { bold, checklist, confirm, cyan, dim, gray, interactive, lime, loader, logo, pink, tty, violet } from "./ui.ts";
import { compact, money, int, hour12, duration } from "../shared/format.ts";
import type { Stats } from "../shared/types.ts";

declare const VIBED_VERSION: string;
const VERSION = typeof VIBED_VERSION === "string" ? VIBED_VERSION : "dev";

async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: "string", short: "y" },
      port: { type: "string", short: "p" },
      "no-open": { type: "boolean" },
      "no-cache": { type: "boolean" },
      share: { type: "boolean" },
      "no-share": { type: "boolean" },
      forget: { type: "boolean" },
      yes: { type: "boolean" },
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
  ${gray("--yes")}                skip the questions (all agents, last sharing choice)
  ${gray("--share / --no-share")} compare anonymously with everyone, or don't (asked otherwise)
  ${gray("--forget")}             delete what you shared for the year and stop sharing
  ${gray("--json")}               print the stats as JSON and exit
  ${gray("--out, -o <file>")}     save the stats JSON to a file
  ${gray("--no-open")}            don't open the browser
  ${gray("--no-cache")}           re-read every log (normally unchanged files are skipped)
  ${gray("--port, -p <n>")}       local port (default 2026)

  Your history is read on your machine. Only if you say yes, anonymous totals
  are sent to compare you with everyone. Prompts, code and paths never leave.
`);
    return;
  }

  const now = new Date();
  // in January people want last year's recap
  const year = values.year ? Number(values.year) : now.getMonth() === 0 && now.getDate() < 20 ? now.getFullYear() - 1 : now.getFullYear();
  const from = new Date(year, 0, 1).getTime();
  const to = new Date(year + 1, 0, 1).getTime();
  const quiet = !!values.json;
  const ask = interactive && !quiet && !values.yes;

  // ── --forget: delete the shared entry for this year and turn sharing off
  if (values.forget) {
    if (!API) return console.log("  Sharing isn't set up in this build: nothing was ever sent.");
    const p0 = prefs();
    if (!p0.id) console.log(gray("  No install id on this machine; trying with your history instead."));
    const r = await collect(from, to, null, null, {});
    const s0 = buildStats(r.data, year, AGENT_NAMES, r.info.ms);
    const n = await forget(year, ids(s0, p0.id || "none"));
    savePrefs({ ...p0, share: false, last: undefined });
    if (n === null) console.log("  Couldn't reach the server. Sharing is off on this machine; try --forget again later.");
    else console.log(`  ${lime("✓")} ${n ? `Deleted your ${year} entry.` : `Nothing shared for ${year}.`} Sharing is now off on this machine.`);
    return;
  }

  // ── 1. which agents
  const found = discover(from);
  if (!found.agents.length) {
    if (quiet) return console.log(JSON.stringify(null));
    console.log(`\n${logo()}\n\n  ${dim("No AI agent history found for " + year + ".")}\n  ${dim("Supported: " + Object.values(AGENT_NAMES).join(", "))}\n`);
    return;
  }
  if (!quiet) console.log(`\n  ${bold("vibed")} ${lime("■")} ${dim(`your ${year} with AI agents`)}\n`);
  let only = new Set(found.agents.map((a) => a.id));
  if (ask && found.agents.length > 1) {
    const picked = await checklist(
      `Found ${found.agents.length} agents on this machine. Which ones go in your recap?`,
      found.agents.map((a) => ({ label: a.name, hint: a.bytes ? `${a.files} files · ${size(a.bytes)}` : "database", checked: true })),
    );
    only = new Set(found.agents.filter((_, i) => picked[i]).map((a) => a.id));
  }

  // ── 2. sharing: asked once up front so the rest runs in one go
  const p = prefs();
  // random, local only; created once
  const rawId = p.id || randomUUID();
  let share = false;
  if (API && !quiet) {
    if (values["no-share"]) share = false;
    else if (values.share) share = true;
    else if (ask) {
      share = await confirm(
        "See how your year stacks up against everyone?",
        [
          `Share ${bold("anonymous totals")} and your card shows your worldwide rank, like ${lime("Top 3% in tokens")}.`,
          `Only rounded numbers (tokens, cost, prompts, days, streak, agents, models, title) and your country.`,
          `${bold("Never")} your prompts, code, file or project names. No account, no IP stored.`,
        ],
        "Yes, rank me",
        "No thanks",
        p.share ?? true,
        { d: { label: "see every field", show: () => gray(FIELDS) } },
      );
      // the random id is only created and kept when sharing
      savePrefs({ ...p, share, ...(share ? { id: rawId } : {}) });
    } else share = !!p.share && !!values.yes;
  } else if (values.share && quiet) share = !!API;

  // ── 3. the work, under the loader
  const selfURL = new URL(import.meta.url);
  const workerURL = selfURL.pathname.endsWith(".ts") && !("Bun" in globalThis) ? null : selfURL;
  // the cache is keyed by version: a new vibed re-reads everything once
  const cache = values["no-cache"] || VERSION === "dev" ? null : new FileCache(VERSION, from, to);
  let stats!: Stats;
  let info!: CollectInfo;
  let url = "";
  const names = [...only].map((id) => AGENT_NAMES[id]);
  const run = async (update: (d: string, p?: number) => void) => {
    const r = await collect(from, to, workerURL, cache, {
      tasks: found.tasks,
      only,
      onProgress: (done, total) => total > 0 && update(`${size(done)} of ${size(total)}`, done / total),
    });
    info = r.info;
    stats = buildStats(r.data, year, AGENT_NAMES, r.info.ms);
    if (r.info.cached) update(`${int(r.info.cached)} files unchanged since last run`, 1);
    else update(`${size(r.info.bytes)} in ${(r.info.ms / 1000).toFixed(1)}s`, 1);
  };

  if (quiet) {
    await run(() => {});
    if (share) {
      savePrefs({ ...prefs(), id: rawId });
      stats.global = (await compare(payload(stats, VERSION, rawId), prefs())) ?? undefined;
    }
  } else {
    await loader(`Building your ${year} from ${names.length === 1 ? names[0] : `${names.length} agents`}`, [
      { label: `Reading ${names.length === 1 ? names[0] : "your agents"}' history`, run, min: 700 },
      {
        label: "Counting tokens, streaks and habits",
        run: async (u) => u(`${compact(stats.totals.tokens)} tokens · ${int(stats.totals.prompts)} prompts · ${stats.archetype.title}`),
        min: 450,
      },
      ...(share
        ? [
            {
              label: "Comparing your year with everyone",
              run: async (u: (d: string) => void) => {
                savePrefs({ ...prefs(), id: rawId });
                const g = await compare(payload(stats, VERSION, rawId), prefs());
                if (g) {
                  stats.global = g;
                  u(g.early || g.tokens === undefined ? `you're one of the first ${int(g.total)} people to share` : `top ${top(g.tokens)} in tokens · ${int(g.total)} people so far`);
                } else u("couldn't reach the server, skipped");
              },
              min: 500,
            },
          ]
        : []),
      {
        label: "Setting the stage for your video",
        run: async (u: (d: string) => void) => {
          url = await startServer(stats, values.port ? Number(values.port) : 2026);
          u(url);
        },
        min: 500,
      },
    ]);
  }
  // written after the work is done; never in the way
  if (cache) setImmediate(() => cache.save());

  if (values.out) writeFileSync(values.out, JSON.stringify(stats, null, 2));
  if (quiet) {
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }
  printSummary(stats, info);
  console.log(`  ${lime("→")} ${bold("Your recap and video:")} ${bold(cyan(url))}`);
  console.log(gray(`    ${share ? "anonymous totals shared · " : "nothing left your machine · "}Ctrl+C to stop\n`));
  if (!values["no-open"]) openBrowser(url);
  await new Promise(() => {});
}

const FIELDS = `
    Totals rounded to 3 digits: tokens, cost, prompts, sessions, lines, active hours.
    Active days, longest streak, peak hour, average session, your title, vibed version.
    Agents and models with their token counts; top tools and languages as percentages.
    Your hour, weekday and month mix as percentages; habits per 100 prompts (please, why…).
    Two one-way hashes (a random install id, your first days' activity) so a re-run updates
    your entry instead of adding one. Never prompts, code, commands or names of files,
    folders or projects. The server keeps your country (two letters, for country rankings),
    but no IP, user agent or exact time.`;

const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
};
const size = (b: number) => (b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : b >= 1e6 ? Math.round(b / 1e6) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB");
const top = (p: number) => {
  const v = (1 - p) * 100;
  return (v < 1 ? Math.max(0.1, Math.round(v * 10) / 10) : Math.max(1, Math.round(v))) + "%";
};

function printSummary(s: Stats, info: CollectInfo) {
  const t = s.totals;
  const pad = (x: string, n: number) => x + " ".repeat(Math.max(0, n - x.length));
  console.log("");
  for (const a of s.agents.slice(0, 8)) console.log(`  ${pad(a.name, 14)} ${pad(compact(a.tokens) + " tokens", 16)} ${gray(int(a.prompts) + " prompts")}`);
  if (!s.agents.length) return;
  console.log("");
  const g = s.global;
  const rank = (p: number | undefined) => (g && !g.early && p !== undefined ? gray(`  top ${top(p)}`) : "");
  const row = (label: string, value: string, extra = "") => console.log(`  ${gray(pad(label, 14))} ${bold(value)}${extra}`);
  row("tokens", compact(t.tokens), rank(g?.tokens));
  if (t.cost > 0) row("api value", money(t.cost), rank(g?.cost));
  row("prompts", int(t.prompts), rank(g?.prompts));
  row("active days", `${t.activeDays}${s.streak.longest > 1 ? gray(`  · ${s.streak.longest}-day streak`) : ""}`, rank(g?.activeDays));
  if (s.peakHour >= 0) row("peak hour", hour12(s.peakHour));
  if (s.models[0]) row("top model", s.models[0].name);
  if (s.longestSession) row("longest run", duration(s.longestSession.ms));
  console.log(`\n  ${dim("You are")} ${bold(tty ? pink(s.archetype.title) : s.archetype.title)}${g ? gray(`  ·  compared with ${int(g.total)} people`) : ""}`);
  if (g?.country && typeof g.countryTokens === "number") console.log(gray(`  ${countryName(g.country)}: top ${top(g.countryTokens)} in tokens of ${int(g.countryTotal || 0)} people`));
  console.log("");
  for (const n of s.notes) if (n.includes("needs Node")) console.log(gray(`  ! ${n}`));
  void violet;
  void info;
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

/** Serves the recap page on localhost; returns its URL. Stops after an hour without requests. */
async function startServer(stats: Stats, port: number): Promise<string> {
  const dir = webDir();
  const json = JSON.stringify(stats).replace(/</g, "\\u003c");
  const html = readFileSync(join(dir, "index.html"), "utf8").replace("<!--VIBED-->", `<script>window.__VIBED__=${json}</script>`);
  const assetCache = new Map<string, Buffer>();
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
    if (!file.startsWith(dir + sep)) {
      res.writeHead(404);
      return res.end("not found");
    }
    let body = assetCache.get(file);
    if (!body) {
      if (!existsSync(file)) {
        res.writeHead(404);
        return res.end("not found");
      }
      body = readFileSync(file);
      assetCache.set(file, body);
    }
    // fonts never change; scripts may change between vibed versions served on the same port
    const immutable = extname(file) === ".woff2" || /-[a-z0-9]{8}\.js$/.test(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" });
    res.end(body);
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
  setInterval(() => Date.now() - last > 3600_000 && process.exit(0), 60_000).unref();
  return `http://localhost:${bound}`;
}

/** The default browser on macOS, Windows, WSL and Linux. Best effort: the URL is printed above, and a missing
 *  opener (no xdg-open on a server or WSL) must not take the CLI down, so failures fall through to the next one. */
function openBrowser(url: string) {
  const wsl = process.platform === "linux" && (!!process.env.WSL_DISTRO_NAME || /microsoft/i.test(release()));
  const openers: [string, string[]][] =
    process.platform === "darwin"
      ? [["open", [url]]]
      : process.platform === "win32"
        ? [["cmd", ["/c", "start", "", url]]]
        : [...(wsl ? ([["wslview", [url]], ["cmd.exe", ["/c", "start", "", url]]] as [string, string[]][]) : []), ["xdg-open", [url]]];
  const tryNext = (i: number) => {
    if (i >= openers.length) return;
    const [cmd, args] = openers[i];
    try {
      const child = spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true, ...(cmd === "cmd.exe" && existsSync("/mnt/c") ? { cwd: "/mnt/c" } : {}) });
      let failed = false; // 'exit' can follow 'error': move on once
      const fail = () => !failed && ((failed = true), tryNext(i + 1));
      child.on("error", fail);
      child.on("exit", (code) => code && fail());
      child.unref();
    } catch {
      tryNext(i + 1);
    }
  };
  tryNext(0);
}

// entry last: everything above is initialized before main() runs
if (!isMainThread && workerData?.vibed) {
  const results = parseFiles(workerData.files, workerData.from, workerData.to, (n) => parentPort!.postMessage({ progress: n }));
  parentPort!.postMessage({ results });
} else {
  main().catch((e) => {
    console.error(e?.stack || e);
    process.exit(1);
  });
}
