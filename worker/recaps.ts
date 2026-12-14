import { personal, standings } from "./rankings";
import { best, METRICS, percentile, MIN_GROUP } from "../src/shared/rankings.ts";
import { compact, escHTML } from "../src/shared/format.ts";
import { RECAP_HEADERS } from "../src/shared/headers.ts";
import { publicSnapshot, publicStats } from "../src/shared/recap.ts";
import { socialCard } from "./social-card";
import type { Env } from "./index";

// Cache rendered bytes only. Every request still checks D1 and the current content
// digest so updates and removals are respected across Worker isolates.
const cards = new Map<string, { revision: string; png: ArrayBuffer }>();

export async function writeRecap(req: Request, env: Env, uuid: string, owner: string, canCreate: boolean, data?: unknown, ranking?: string|null) {
  if (req.method === "DELETE") {
    const removed = await env.DB.prepare("DELETE FROM recaps WHERE uuid = ? AND owner_hash = ? RETURNING uuid").bind(uuid, owner).first();
    if (!removed && await env.DB.prepare("SELECT 1 FROM recaps WHERE uuid = ?").bind(uuid).first()) return new Response(null, {status: 403});
  } else {
    const stats = publicSnapshot(data);
    if (!stats) return new Response(null, { status: 400 });
    // Older, independently generated UUIDs may only be updated by their existing owner.
    const sql = canCreate
      ? `INSERT INTO recaps (uuid, owner_hash, stats) VALUES (?1, ?2, ?3)
         ON CONFLICT(uuid) DO UPDATE SET stats = excluded.stats WHERE recaps.owner_hash = excluded.owner_hash RETURNING uuid`
      : "UPDATE recaps SET stats = ?3 WHERE uuid = ?1 AND owner_hash = ?2 RETURNING uuid";
    // Every link change requires the page key. Linking also proves ownership of the yearly ranking.
    const writes = [
      env.DB.prepare(sql).bind(uuid, owner, JSON.stringify(stats)),
      env.DB.prepare("DELETE FROM ranking_links WHERE uuid=?1 AND EXISTS(SELECT 1 FROM recaps WHERE uuid=?1 AND owner_hash=?2)").bind(uuid,owner),
    ];
    if (ranking) writes.push(env.DB.prepare(`INSERT OR REPLACE INTO ranking_links(rid,uuid)
      SELECT r.rid,p.uuid FROM results r,recaps p WHERE r.id=?1 AND r.year=?2 AND p.uuid=?3 AND p.owner_hash=?4 RETURNING uuid`)
      .bind(ranking,stats.year,uuid,owner));
    const result = await env.DB.batch(writes);
    if (!result[0].results?.length) return new Response(null, { status: 403 });
    cards.delete(uuid);
    return Response.json({ uuid, linked: !!result[2]?.results?.length }, { headers: { "cache-control": "no-store" } });
  }
  cards.delete(uuid);
  return Response.json({ uuid }, { headers: { "cache-control": "no-store" } });
}

export async function readRecap(req: Request, env: Env, uuid: string, image: boolean) {
  const headers = new Headers({ ...RECAP_HEADERS, "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" });
  const row = await env.DB.prepare("SELECT stats,l.rid FROM recaps LEFT JOIN ranking_links l USING(uuid) WHERE uuid = ?").bind(uuid).first<{ stats: string; rid: number|null }>();
  if (!row) return new Response("Recap not found", { status: 404, headers });
  headers.set("content-type", image ? "image/png" : "text/html; charset=utf-8");
  if (req.method === "HEAD") return new Response(null, { headers });
  const ranks = row.rid == null ? null : await standings(env.DB, uuid, false, true).first<Record<string,number>>();
  const global = ranks && ranks.total >= MIN_GROUP ? personal(ranks) : undefined;
  const version = (await crypto.subtle.digest("SHA-256", new TextEncoder().encode(row.stats + (global ? JSON.stringify(global) : "")))).slice(0, 16);
  const rev = Array.from(new Uint8Array(version), x => x.toString(16).padStart(2, "0")).join("");
  const hit = image && cards.get(uuid);
  if (hit && hit.revision === rev) return new Response(hit.png, { headers });
  // Re-apply the public allowlist on reads, including snapshots from older releases.
  const stats = publicStats(JSON.parse(row.stats));
  if (!stats) return new Response("Recap not found", { status: 404, headers });
  if (global) stats.global = global;
  if (image) {
    const png = await (await socialCard(stats)).arrayBuffer();
    cards.set(uuid, { revision: rev, png });
    if (cards.size > 24) cards.delete(cards.keys().next().value!);
    return new Response(png, { headers });
  }
  const url = escHTML(new URL(req.url).origin + "/r/" + uuid);
  const title = `My ${stats.year} in AI · ${escHTML(stats.archetype.title)}`;
  const t = stats.totals;
  const first = best(global)[0];
  const desc = (first ? `${percentile(first)} · ${METRICS[first.metric][0]} · ` : "") + `${compact(t.tokens)} tokens · ${compact(t.prompts)} prompts · ${t.activeDays} active days · ${stats.streak.longest}-day streak`;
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
<div class="tip" id="tip" role="tooltip"></div><script type="application/json" id="recap">${JSON.stringify(stats).replaceAll("<", "\\u003c")}</script></body></html>`, { headers });
}
