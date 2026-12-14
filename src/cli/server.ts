import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { RECAP_HEADERS } from "../shared/headers.ts";
import type { Stats } from "../shared/types.ts";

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
export async function startServer(stats: Stats, port: number, dir = webDir()) {
  // Workers and --json do not need the HTTP stack.
  const { createServer } = await import("node:http");
  const key = randomBytes(24).toString("base64url");
  const json = JSON.stringify(stats).replace(/[<>\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const html = readFileSync(join(dir, "index.html"), "utf8").replace("<!--YEARIN_AI-->", () => `<script type="application/json" id="local-stats">${json}</script>`);
  const assetCache = new Map<string, Buffer>();
  const baseHeaders = { ...RECAP_HEADERS, "cross-origin-resource-policy": "same-origin" };
  let last = Date.now();
  const server = createServer((req, res) => {
    // Block DNS rebinding attacks against localhost so external origins cannot read /stats.json
    const host = (req.headers.host || "").toLowerCase();
    if ((host !== `localhost:${bound}` && host !== `127.0.0.1:${bound}`) ||
        (req.headers.origin && req.headers.origin !== "http://" + host) ||
        ["cross-site", "same-site"].includes(req.headers["sec-fetch-site"] as string)) {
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
    // Only the URL printed by this invocation can read the inline data or JSON.
    if (["/", "/index.html", "/stats.json"].includes(url.pathname)) {
      if (url.searchParams.get("key") !== key) return send(403, { ...baseHeaders, "cache-control": "no-store" }, "forbidden");
      last = Date.now();
    }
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
    if (!file.startsWith(dir + sep) || !Object.hasOwn(MIME, extname(file)) || extname(file) === ".html") {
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
      server.listen(p, "127.0.0.1", () => {
        server.off("error", reject);
        resolve((server.address() as { port: number }).port);
      });
    });
  let bound = 0;
  for (const p of [port, port + 1, port + 2, port + 3, 0]) {
    try {
      bound = await listen(p);
      break;
    } catch {}
  }
  if (!bound) throw new Error("Cannot start the local recap server.");
  const timer = setInterval(() => {
    if (Date.now() - last > 3600_000) server.close();
  }, 60_000).unref();
  server.once("close", () => clearInterval(timer));
  return { url: `http://localhost:${bound}/?key=${key}`, server };
}
