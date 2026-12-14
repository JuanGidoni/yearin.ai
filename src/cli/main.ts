import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { parseArgs } from "node:util";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, writeFileSync } from "node:fs";
import { join, extname, normalize, sep } from "node:path";
import { release } from "node:os";
import { fileURLToPath } from "node:url";
import { collect, discover, parseFiles, AGENT_NAMES } from "./collect.ts";
import { FileCache } from "./cache.ts";
import { publishRecap } from "./publish.ts";
import { buildStats } from "./stats.ts";
import { API, compare, forget, ids, installId, payload, prefs, savePrefs } from "./share.ts";
import { bold, checklist, confirm, cyan, dim, gray, interactive, lime, loader, logo, pink, tty } from "./ui.ts";
import { compact, countryName, money, int, hour12, duration, topPctNum as top } from "../shared/format.ts";
import type { Stats } from "../shared/types.ts";

declare const YEARIN_AI_VERSION: string;
const VERSION = typeof YEARIN_AI_VERSION === "string" ? YEARIN_AI_VERSION : "dev";

async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: "string", short: "y" },
      port: { type: "string", short: "p" },
      "no-open": { type: "boolean" },
      "no-cache": { type: "boolean" },
      share: { type: "boolean" },
      "no-share": { type: "boolean" },
      publish: { type: "boolean" },
      "no-publish": { type: "boolean" },
      unpublish: { type: "boolean" },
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

  ${bold("npx yearin.ai")}        Your year in AI.
  ${gray("--year, -y <yyyy>")}    another year (default: this one)
  ${gray("--yes")}                skip the questions (all agents, last sharing choice)
  ${gray("--share / --no-share")} compare anonymously with everyone, or don't (asked otherwise)
  ${gray("--publish")}            publish or update a public recap and get its URL
  ${gray("--no-publish")}         skip the public link question
  ${gray("--unpublish")}          remove the public recap for this year
  ${gray("--forget")}             delete your anonymous ranking for the year
  ${gray("--json")}               print the stats as JSON and exit
  ${gray("--out, -o <file>")}     save the stats JSON to a file
  ${gray("--no-open")}            don't open the browser
  ${gray("--no-cache")}           re-read every log (normally unchanged files are skipped)
  ${gray("--port, -p <n>")}       local port (default 2026)

  Public links include activity by day, hour and weekday, totals, title,
  agents, languages and tool categories. Prompts, code and paths stay local.
  --no-share keeps everything local. --yes never opts into publication.
`);
    return;
  }

  const now = new Date();
  // in January people want last year's recap
  const year = values.year ? Number(values.year) : now.getMonth() === 0 && now.getDate() < 20 ? now.getFullYear() - 1 : now.getFullYear();
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    console.error(`yearin.ai: invalid --year "${values.year}"`);
    process.exit(1);
  }
  if (values.publish && (values["no-share"] || values["no-publish"] || values.unpublish || values.forget)) {
    console.error("Choose --publish separately from --no-share, --no-publish, --unpublish or --forget.");
    process.exit(1);
  }
  if (values.unpublish) {
    await publishRecap(year);
    console.log(`  Removed the public recap for ${year}.`);
    return;
  }
  const port = values.port ? Number(values.port) : 2026;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`yearin.ai: invalid --port "${values.port}"`);
    process.exit(1);
  }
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
    const n = await forget(year, ids(p0.id || "none", year, r.data.sessions));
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
  if (!quiet) console.log(`\n  ${bold("yearin.ai")} ${lime("■")} ${dim(`Discover how AI shaped your ${year}.`)}\n`);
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
  const rawId = installId(p);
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
  } else if (values.share && quiet && !values["no-share"]) share = !!API;

  // ── 3. the work, under the loader
  const selfURL = new URL(import.meta.url);
  const workerURL = selfURL.pathname.endsWith(".ts") && !("Bun" in globalThis) ? null : selfURL;
  // the cache is keyed by version: a new yearin.ai re-reads everything once
  const cache = values["no-cache"] || VERSION === "dev" ? null : new FileCache(VERSION, from, to);
  let stats!: Stats;
  let sessions: Record<string, { start: number }> = {};
  const names = [...only].map((id) => AGENT_NAMES[id]);
  const run = async (update: (d: string, p?: number) => void) => {
    const r = await collect(from, to, workerURL, cache, {
      tasks: found.tasks,
      only,
      onProgress: (done, total) => total > 0 && update(`${size(done)} of ${size(total)}`, done / total),
    });
    stats = buildStats(r.data, year, AGENT_NAMES, r.info.ms);
    sessions = r.data.sessions;
    if (r.info.cached) update(`${int(r.info.cached)} files unchanged since last run`, 1);
    else update(`${size(r.info.bytes)} in ${(r.info.ms / 1000).toFixed(1)}s`, 1);
  };

  if (quiet) {
    await run(() => {});
    if (share) {
      savePrefs({ ...prefs(), id: rawId });
      stats.global = (await compare(payload(stats, VERSION, ids(rawId, year, sessions)), prefs())) ?? undefined;
    }
  } else {
    await loader(`Building your ${year} from ${names.length === 1 ? names[0] : `${names.length} agents`}`, [
      { label: `Reading history from ${names.length === 1 ? names[0] : "your agents"}`, run, min: 700 },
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
                const g = await compare(payload(stats, VERSION, ids(rawId, year, sessions)), prefs());
                if (g) {
                  stats.global = g;
                  u(g.early || g.tokens === undefined ? `you're one of the first ${int(g.total)} people to share` : `top ${top(g.tokens)} in tokens · ${int(g.total)} people so far`);
                } else u("couldn't reach the server, skipped");
              },
              min: 500,
            },
          ]
        : []),
    ]);
  }
  const partial = only.size < found.agents.length;
  if (!quiet) printSummary(stats);
  const publish = values.publish || (ask && API && stats.agents.length && !values["no-share"] && !values["no-publish"] && await confirm(
    `Publish your ${year} recap on ${new URL(API).host}?`,
    [
      "Anyone with the link can see your video and stats, including daily activity,",
      "hourly and weekday patterns, totals, title, agents, languages and tools.",
      "Prompts, code, project names, costs and location stay off this page.",
      "Skip leaves any previously published page unchanged.",
      `Publishing again updates the same link. Remove it with --unpublish -y ${year}.`,
    ],
    "Publish", "Skip", false,
  ));
  let publicUrl: string | undefined;
  if (publish) {
    try {
      publicUrl = await publishRecap(year, stats);
      if (!quiet) console.log(`  ${lime("→")} ${bold("Share this link:")} ${bold(cyan(publicUrl))}`);
    } catch (e) {
      console.error("Could not confirm publication.", e instanceof Error ? e.message : "");
      if (values.publish) process.exitCode = 1;
    }
  }
  if (publicUrl) stats.publicUrl = publicUrl;
  // the full stats hold prompts and project paths: readable by this user only
  if (values.out) writeFileSync(values.out, JSON.stringify(stats, null, 2), { mode: 0o600 });
  if (quiet) {
    if (cache) cache.save(partial);
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }
  // written after the work is done; never in the way
  if (cache) setImmediate(() => cache.save(partial));
  const url = await startServer(stats, port);
  console.log(`  ${lime("→")} ${bold("Your recap and video:")} ${bold(cyan(url))}`);
  console.log(gray(`    ${!share && !publish ? "nothing left your machine · " : ""}Ctrl+C to stop the local server\n`));
  if (!values["no-open"]) openBrowser(url);
  await new Promise(() => {});
}

const FIELDS = `
    Totals rounded to 3 digits: tokens, cost, prompts, sessions, lines, active hours.
    Active days, longest streak, peak hour, average session, your title, yearin.ai version.
    Agents and models with their token counts; top tools and languages as percentages.
    Your hour, weekday and month mix as percentages.
    Two one-way hashes (a random install id, your first sessions' ids) so a re-run updates
    your entry instead of adding one. Never prompts, code, commands or names of files,
    folders or projects. The server keeps your country (two letters, for country rankings),
    but no IP, user agent or exact time.`;

const size = (b: number) => (b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : b >= 1e6 ? Math.round(b / 1e6) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB");

function printSummary(s: Stats) {
  const t = s.totals;
  const pad = (x: string, n: number) => x + " ".repeat(Math.max(0, n - x.length));
  console.log("");
  for (const a of s.agents.slice(0, 8)) console.log(`  ${pad(a.name, 14)} ${pad(compact(a.tokens) + " tokens", 16)} ${gray(int(a.prompts) + (a.prompts === 1 ? " prompt" : " prompts"))}`);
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
  throw new Error("yearin.ai: web assets not found. Run `bun run build` first.");
}

/** Serves the recap page on localhost; returns its URL. Stops after an hour without requests. */
async function startServer(stats: Stats, port: number): Promise<string> {
  const dir = webDir();
  const json = JSON.stringify(stats).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const html = readFileSync(join(dir, "index.html"), "utf8").replace("<!--YEARIN_AI-->", () => `<script>window.__YEARIN_AI__=${json}</script>`);
  const assetCache = new Map<string, Buffer>();
  const baseHeaders = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY" };
  let last = Date.now();
  const server = createServer((req, res) => {
    last = Date.now();
    // Block DNS rebinding attacks against localhost so external origins cannot read /stats.json
    const host = (req.headers.host || "").toLowerCase();
    if (host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
      res.writeHead(403, baseHeaders);
      return res.end("forbidden");
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { ...baseHeaders, allow: "GET, HEAD" });
      return res.end("method not allowed");
    }
    let url: URL;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      res.writeHead(400, baseHeaders);
      return res.end("bad request");
    }
    const send = (status: number, headers: Record<string, string>, body: string | Buffer) => {
      res.writeHead(status, headers);
      res.end(req.method === "HEAD" ? undefined : body);
    };
    if (url.pathname === "/" || url.pathname === "/index.html") {
      return send(200, { ...baseHeaders, "content-type": MIME[".html"], "cache-control": "no-store" }, html);
    }
    if (url.pathname === "/stats.json") {
      return send(200, { ...baseHeaders, "content-type": MIME[".json"], "cache-control": "no-store" }, json);
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, baseHeaders);
      return res.end("bad request");
    }
    if (decoded.includes("\0")) {
      res.writeHead(400, baseHeaders);
      return res.end("bad request");
    }
    const file = normalize(join(dir, decoded));
    if (!file.startsWith(dir + sep)) {
      res.writeHead(404, baseHeaders);
      return res.end("not found");
    }
    let body = assetCache.get(file);
    if (!body) {
      try {
        if (!statSync(file).isFile()) {
          res.writeHead(404, baseHeaders);
          return res.end("not found");
        }
        body = readFileSync(file);
        assetCache.set(file, body);
      } catch {
        res.writeHead(404, baseHeaders);
        return res.end("not found");
      }
    }
    // fonts never change; scripts may change between yearin.ai versions served on the same port
    const immutable = extname(file) === ".woff2" || /-[a-z0-9]{8}\.js$/.test(file);
    send(200, { ...baseHeaders, "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" }, body);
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
if (!isMainThread && workerData?.yearin) {
  const results = parseFiles(workerData.files, workerData.from, workerData.to, (n) => parentPort!.postMessage({ progress: n }));
  parentPort!.postMessage({ results });
} else {
  main().catch((e) => {
    console.error(e?.stack || e);
    process.exit(1);
  });
}
