import { compact, escHTML } from "../src/shared/format.ts";
import { publicStats } from "../src/shared/recap.ts";
import type { Stats } from "../src/shared/types.ts";
import { socialCard } from "./social-card";
import type { Env } from "./index";

export async function writeRecap(req: Request, env: Env, uuid: string, owner: string, data?: unknown) {
  if (req.method === "DELETE") {
    const removed = await env.DB.prepare("DELETE FROM recaps WHERE uuid = ? AND owner_hash = ? RETURNING uuid").bind(uuid, owner).first();
    if (!removed && await env.DB.prepare("SELECT 1 FROM recaps WHERE uuid = ?").bind(uuid).first()) return new Response(null, {status: 403});
  } else {
    const stats = publicStats(data);
    if (!stats) return new Response(null, { status: 400 });
    const row = await env.DB.prepare(`INSERT INTO recaps (uuid, owner_hash, stats) VALUES (?, ?, ?)
      ON CONFLICT(uuid) DO UPDATE SET stats = excluded.stats WHERE recaps.owner_hash = excluded.owner_hash RETURNING uuid`)
      .bind(uuid, owner, JSON.stringify(stats)).first();
    if (!row) return new Response(null, { status: 403 });
  }
  return Response.json({ uuid }, { headers: { "cache-control": "no-store" } });
}

export async function readRecap(req: Request, env: Env, uuid: string, image: boolean) {
  const headers = new Headers({
    "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  });
  const row = await env.DB.prepare("SELECT stats FROM recaps WHERE uuid = ?").bind(uuid).first<{ stats: string }>();
  if (!row) return new Response("Recap not found", { status: 404, headers });
  const stats: Stats = JSON.parse(row.stats);
  headers.set("content-type", image ? "image/png" : "text/html; charset=utf-8");
  if (req.method === "HEAD") return new Response(null, { headers });
  if (image) return new Response(await socialCard(stats), { headers });
  const url = escHTML(new URL(req.url).origin + "/r/" + uuid);
  const title = `My ${stats.year} in AI · ${escHTML(stats.archetype.title)}`;
  const t = stats.totals;
  const desc = `${compact(t.tokens)} tokens · ${compact(t.prompts)} prompts · ${t.activeDays} active days · ${stats.streak.longest}-day streak`;
  const version = (await crypto.subtle.digest("SHA-256", new TextEncoder().encode(row.stats))).slice(0, 8);
  const rev = Array.from(new Uint8Array(version), x => x.toString(16).padStart(2, "0")).join("");
  const card = url + "/og.png?v=" + rev;
  return new Response(`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — yearin.ai</title><link rel="canonical" href="${url}"><meta name="description" content="${desc}">
<meta property="og:site_name" content="yearin.ai"><meta property="og:type" content="website">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${card}"><meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${title} · ${desc}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${card}">
<link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/recap/app.css">
<script type="module" src="/recap/app.js"></script></head><body>
<header class="top"><a href="/" class="brand px">yearin.ai</a><span id="year" class="year px">${stats.year}</span><a id="meta" class="meta" href="/">Get your recap ↗</a></header>
<main id="app"><section><h1>${title}</h1><p>${desc}</p></section></main>
<footer class="foot"><a href="/privacy">Privacy</a><a href="/" class="px">npx yearin.ai</a></footer>
<div class="tip" id="tip" role="tooltip"></div><script type="application/json" id="recap">${row.stats.replaceAll("<", "\\u003c")}</script></body></html>`, { headers });
}
