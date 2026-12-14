import { rankCard } from "./rank-card.ts";
import { best, METRICS, percentile, rarity } from "../shared/rankings.ts";
import type { Stats } from "../shared/types.ts";
import { accentRamp, compact, countryName, escHTML as esc, formatTime, int, money, pct, hour12, shortDate, topPct, duration, WEEKDAYS, MONTHS } from "../shared/format.ts";
import { buildHeatmap } from "../shared/heatmap.ts";
import { Player } from "../video/player.ts";
import { loadAssets, archetypeAccent, W, H, type VideoOptions } from "../video/render.ts";
import { DEFAULT_TRACK, TRACKS, type TrackId } from "../video/tracks.ts";
import { agentMark, makerMark, markHTML } from "../shared/logos.ts";
import { iconPixels } from "../video/icons.ts";

declare global {
  interface Window {
    __YEARIN_AI__?: Stats;
  }
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const storeGet = (k: string, d: string) => {
  try {
    return localStorage.getItem("yearin.ai:" + k) ?? localStorage.getItem("vibeyear:" + k) ?? localStorage.getItem("vibed:" + k) ?? d;
  } catch {
    return d;
  }
};
const storeSet = (k: string, v: string) => {
  try {
    localStorage.setItem("yearin.ai:" + k, v);
  } catch {}
};
let ACCENT = "#ffffff";
let RAMP: readonly string[] = ["#141414", "#3d3d3d", "#6e6e6e", "#a9a9a9", "#ffffff"];

const recap = document.getElementById("recap");
const published = !!recap;

function linkControls(url: string) {
  const panel = document.createElement("div");
  panel.className = "recap-link";
  const label = published ? "<span>Share this recap</span>" : `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open public recap ↗</a>`;
  panel.innerHTML = `${label}
    <button type="button" class="copy-link" aria-live="polite">Copy link</button>
    <button type="button" class="share-link">Share</button>`;
  const copy = $(".copy-link", panel);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied!";
      setTimeout(() => copy.textContent = "Copy link", 2000);
    } catch {
      window.prompt("Copy the public link", url);
    }
  };
  const share = $(".share-link", panel);
  if (!navigator.share) share.remove();
  else share.onclick = () => navigator.share({ title: document.title, url }).catch(() => {});
  return panel;
}

async function boot() {
  const data = recap ?? document.getElementById("local-stats");
  const s: Stats = data ? JSON.parse(data.textContent) : window.__YEARIN_AI__ ?? (await (await fetch("/stats.json" + location.search)).json());
  data?.remove();
  $("#year").textContent = String(s.year);
  if (published) s.publicUrl = location.origin + location.pathname;
  else $("#meta").textContent = `read locally in ${(s.collectMs / 1000).toFixed(1)}s`;
  // the page wears the color of your archetype
  ACCENT = archetypeAccent(s.archetype.id);
  RAMP = accentRamp(ACCENT);
  document.documentElement.style.setProperty("--accent", ACCENT);
  const app = $("#app");
  if (!s.agents.length) {
    app.innerHTML = `<div class="empty"><p class="px" style="font-size:32px;color:#fff">No agent history for ${s.year}</p><p>Use Claude Code, Codex, Antigravity, Grok Build, OpenCode, Copilot CLI, Junie, Grok… and come back.</p></div>`;
    return;
  }
  const assets = loadAssets(s, "/");
  app.innerHTML = playerHTML(s) + `<div class="stats">${statsHTML(s)}</div>`;
  if (s.publicUrl && /^https?:\/\//.test(s.publicUrl)) {
    const links = linkControls(s.publicUrl);
    $(".controls").after(links);
  }
  rankCard(s, ACCENT);
  drawPersona(s);
  tooltips();
  await assets;
  const music = storeGet("music", DEFAULT_TRACK);
  const opts: VideoOptions = {
    showCost: !published && storeGet("cost", "1") === "1",
    showProject: !published && storeGet("project", "0") === "1",
    music: TRACKS.find((t) => t.id === music)?.id ?? DEFAULT_TRACK,
  };
  setupPlayer(s, opts);
}

function playerHTML(s: Stats) {
  return `<section class="player" aria-label="yearin.ai video">
    <div class="screen" id="screen"><canvas id="video" width="${W / 4}" height="${H / 4}"></canvas>
      <button class="play" id="play" aria-label="Play"><span><svg width="22" height="26" viewBox="0 0 22 26"><path d="M0 0h4v2h4v2h4v2h4v2h4v2h2v6h-2v2h-4v2h-4v2H8v2H4v2H0z" fill="#000"/></svg></span></button>
    </div>
    <div class="controls">
      <button class="icon-btn" id="toggle" aria-label="Play or pause">${ICON_PLAY}</button>
      <div class="scrub" id="scrub" role="slider" aria-label="Seek" tabindex="0"><i id="fill"></i></div>
      <button class="icon-btn" id="mute" aria-label="Mute">${ICON_SOUND}</button>
      <span class="time px" id="time">0:00</span>
    </div>
    <div class="opts">
      <div class="seg" role="radiogroup" aria-label="Music">${TRACKS.map((t) => `<label><input type="radio" name="music" value="${t.id}" /><span>${t.name}</span></label>`).join("")}</div>
      <label class="check"><input type="checkbox" id="optCost" /> Show API value</label>
      <label class="check"><input type="checkbox" id="optProject" /> Show my top project${s.projects[0] ? ` (${esc(s.projects[0].name)})` : ""}</label>
      <div class="actions">
        <button class="btn" id="download"><span class="bar" id="bar"></span><em id="dlLabel">Download video</em></button>
        <button class="btn ghost" id="image" title="Save the summary card as a PNG">Image</button>
        <button class="btn ghost" id="share" hidden>Share</button>
      </div>
      <p class="note" id="dlNote">1080×1920 MP4 with sound, rendered by your browser.</p>
    </div>
  </section>`;
}
const ICON_PLAY = `<svg width="12" height="14" viewBox="0 0 12 14"><path d="M0 0h3v2h3v2h3v2h3v2H9v2H6v2H3v2H0z" fill="#fff"/></svg>`;
const ICON_PAUSE = `<svg width="12" height="14" viewBox="0 0 12 14"><path d="M1 0h3v14H1zM8 0h3v14H8z" fill="#fff"/></svg>`;
const ICON_SOUND = `<svg width="16" height="14" viewBox="0 0 16 14"><path d="M0 4h3l4-4h2v14H7l-4-4H0zM11 4h2v6h-2zM14 2h2v10h-2z" fill="#fff"/></svg>`;
const ICON_MUTED = `<svg width="16" height="14" viewBox="0 0 16 14"><path d="M0 4h3l4-4h2v14H7l-4-4H0zM11 5h2v2h-2zM13 7h2v2h-2zM13 3h2v2h-2zM11 9h2v2h-2z" fill="#fff"/></svg>`;

function kpi(label: string, value: string, sub = "") {
  return `<div class="kpi"><span>${esc(label)}</span><b>${value}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
}
function row(name: string, value: string, share: number, sub = "", logo = "", color = "") {
  return `<div class="row${share >= 0.999 ? " lead" : ""}"><span class="name">${logo}${esc(name)}${sub ? ` <small>${esc(sub)}</small>` : ""}</span><span class="v">${esc(value)}</span><span class="track"><i style="width:${Math.max(0.6, share * 100).toFixed(1)}%${color ? ";background:" + color : ""}"></i></span></div>`;
}

function statsHTML(s: Stats) {
  const t = s.totals;
  const multi = s.agents.length > 1;
  const out: string[] = [];
  out.push(`<section class="hero"><h1>${published ? "My" : "Your"} ${s.year} <br><span class="acc">in AI.</span></h1>
    <div class="persona"><canvas id="persona" width="16" height="16" aria-hidden="true"></canvas><div><b>${esc(s.archetype.title)}</b><p>${esc(s.archetype.line)}</p></div></div>
    ${worldwide(s)}
    <div class="kpis">
      ${kpi("Tokens", compact(t.tokens), `${pct(t.cacheRead / Math.max(1, t.tokens))} from cache`)}
      ${published ? kpi("Peak hour", hour12(s.peakHour)) : kpi("API value", t.cost >= 0.01 ? money(t.cost) : "—", "at list prices")}
      ${kpi("Prompts", int(t.prompts), published ? "" : `${Math.round(s.prompt.avgWords)} words on average`)}
      ${kpi("Active days", String(t.activeDays), s.streak.longest > 1 ? `${s.streak.longest}-day best streak` : "")}
      ${kpi("Sessions", int(t.sessions), t.activeHours >= 1 ? `${int(t.activeHours)} hours of active work` : "")}
      ${kpi(t.linesAdded ? "Lines written" : "Tool calls", compact(t.linesAdded || t.toolCalls), t.linesAdded ? `${compact(t.linesRemoved)} removed` : "")}
    </div></section>`);

  out.push(`<section class="sec"><h2><span>Activity</span><em>${s.busiestDay ? `busiest: ${shortDate(s.busiestDay.date)}` : ""}</em></h2>${heatSVG(s)}
    <div class="legend"><span>${s.streak.current > 1 ? `on a ${s.streak.current}-day streak now` : ""}</span><span class="sp"></span>less ${RAMP.map((c) => `<i style="background:${c}"></i>`).join("")} more</div></section>`);

  const wdMax = Math.max(...s.weekdays, 1);
  out.push(`<section class="sec grid2">
    <div><h2><span>Hour of day</span><em>peak ${hour12(s.peakHour)}</em></h2>${barsSVG(s.hours, s.peakHour, (i, v) => `${hour12(i)} · ${int(v)} prompts`)}<div class="axis"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div>
      <p class="note">${pct(s.nightShare)} after midnight · ${pct(s.earlyShare)} before 9 AM</p></div>
    <div><h2><span>Day of week</span><em>${pct(s.weekendShare)} on weekends</em></h2><div class="rows">${[1, 2, 3, 4, 5, 6, 0]
      .map((d) => row(WEEKDAYS[d], int(s.weekdays[d]), s.weekdays[d] / wdMax))
      .join("")}</div></div></section>`);

  const aMax = Math.max(...s.agents.map((a) => a.tokens), 1);
  out.push(`<section class="sec"><h2><span>Agents</span><em>${s.agents.length} used</em></h2><div class="rows">${s.agents
    .map((a) => {
      const mark = agentMark(a.id, a.name);
      return row(a.name, a.tokens ? compact(a.tokens) : "—", a.tokens / aMax, `${int(a.prompts)} prompts · ${int(a.sessions)} sessions${a.cost >= 1 ? " · " + money(a.cost) : ""}`, markHTML(mark), mark.color);
    })
    .join("")}</div></section>`);

  const chips = (list: { name: string; count: number }[]) => `<div class="chips">${list.map((x) => `<span class="chip">${esc(x.name)} <b>${compact(x.count)}</b></span>`).join("")}</div>`;
  if (published) {
    if (s.tools.length || s.languages.length) out.push(`<section class="sec grid2">
      ${s.tools.length ? `<div><h2>Tools</h2>${chips(s.tools)}</div>` : ""}
      ${s.languages.length ? `<div><h2>Languages</h2>${chips(s.languages)}</div>` : ""}
    </section>`);
    return out.join("");
  }

  const mMax = Math.max(...s.models.map((m) => m.tokens), 1);
  out.push(`<section class="sec grid2">
    <div><h2><span>Models</span><em>${s.models.length}${s.models.length >= 12 ? "+" : ""}</em></h2><div class="rows">${s.models
      .slice(0, 8)
      .map((m) => {
        const maker = makerMark(m.id);
        return row(m.name, compact(m.tokens), m.tokens / mMax, [maker?.name, m.cost >= 1 ? money(m.cost) : ""].filter(Boolean).join(" · "), markHTML(maker), maker?.color);
      })
      .join("")}</div></div>
    <div><h2><span>Projects</span><em>${int(t.projects)} total</em></h2><div class="rows">${s.projects
      .slice(0, 8)
      .map((p) => row(p.name, int(p.prompts), p.prompts / Math.max(1, s.projects[0].prompts), p.agents.length > 1 ? p.agents.join(", ") : ""))
      .join("")}</div></div></section>`);

  out.push(`<section class="sec grid2">
    <div><h2><span>Tools your agents used</span><em>${compact(t.toolCalls)} calls</em></h2>${chips(s.tools)}</div>
    <div><h2><span>Commands they ran</span></h2>${chips(s.commands)}</div>
    <div><h2><span>Languages touched</span></h2>${chips(s.languages)}</div>
    <div><h2><span>Slash commands</span></h2>${s.slash.length ? chips(s.slash) : `<p class="note">none</p>`}</div></section>`);

  const w = s.words;
  out.push(`<section class="sec"><h2><span>Habits</span><em>${compact(t.promptWords)} words typed</em></h2><div class="habits">
    ${kpi("Please & thanks", int(w.please + w.thanks))}
    ${kpi("Sorry", int(w.sorry))}
    ${kpi("Swear words", int(w.swears))}
    ${kpi("Asked “why?”", int(w.why))}
    ${kpi("Asked for a fix", int(w.fix))}
    ${kpi("Stopped mid-answer", int(w.interrupts))}
    ${kpi("“Continue” and friends", int(w.continue))}
    ${kpi("“Absolutely right”", int(w.absolutelyRight))}
    ${kpi("Catchphrase", s.favoritePrompt ? "“" + esc(s.favoritePrompt.text.slice(0, 18)) + "”" : "—", s.favoritePrompt ? `typed ${s.favoritePrompt.count} times` : "")}
  </div></section>`);

  out.push(`<section class="sec"><h2><span>Sessions</span></h2><div class="kpis">
    ${kpi("Average session", s.avgSessionMin >= 1 ? `${Math.round(s.avgSessionMin)}m` : "—", "of active work")}
    ${kpi(
      "Longest run",
      s.longestSession ? duration(s.longestSession.ms) : "—",
      s.longestSession
        ? `${s.longestSession.project || s.longestSession.agent}${Number.isFinite(s.longestSession.start) ? " · " + shortDate(new Date(s.longestSession.start).toISOString().slice(0, 10)) : ""}`
        : "",
    )}
    ${kpi(
      multi ? "Top agent" : "Top model",
      (multi ? markHTML(s.agents[0] ? agentMark(s.agents[0].id, s.agents[0].name) : null, 28) : markHTML(s.models[0] ? makerMark(s.models[0].id) : null, 28)) +
        esc((multi ? s.agents[0]?.name : s.models[0]?.name) || "—"),
    )}
  </div></section>`);

  const notes = [...s.notes, `Costs use public API list prices (LiteLLM); subscriptions bill differently. Tokens include cache reads and writes.`];
  out.push(`<section class="notes">${notes.map((n) => `<p>${esc(n)}</p>`).join("")}</section>`);
  return out.join("");
}

function worldwide(s: Stats) {
  const g = s.global;
  if (!g) return "";
  if (g.early || g.tokens === undefined)
    return `<div class="world"><span class="world-title px">Worldwide</span><span class="world-sub">You're one of the first ${int(g.total)} people to share. Rankings open once more join.</span></div>`;
  const ranks = best(g);
  if (ranks.length) {
    const chips = ranks.map(p => `<span class="chip"><b class="px">${percentile(p)}</b> ${METRICS[p.metric][0]}
      · #${int(p.position)} worldwide${p.local && g.country ? ` · #${int(p.local)} in ${esc(countryName(g.country))}` : ""}</span>`);
    return `<div class="world"><span class="world-title px">Worldwide</span><span class="world-sub">${int(g.total)} participants</span>
      <div class="chips">${chips.join("")}</div>
      ${g.personality ? `<p>${rarity(g)} of participants share this AI personality · ${esc(s.archetype.title)}</p>` : ""}
      <details><summary>Share a ranking card</summary>
        <canvas id="rank-card" width="1200" height="630" aria-label="Preview your ranking card"></canvas>
        <select id="rank-select" aria-label="Rank to share">${ranks.map(r => `<option>${METRICS[r.metric][0]}</option>`).join("")}</select>
        <button id="rank-save">Save PNG</button> <button id="rank-share">Share PNG</button>
      </details></div>`;
  }
  const items = ([
    ["tokens", g.tokens],
    ["API value", g.cost],
    ["prompts", g.prompts],
    ["active days", g.activeDays],
    ["streak", g.streak],
    ["lines", g.lines],
  ] as [string, number | undefined][]).filter((x): x is [string, number] => typeof x[1] === "number");
  const place = g.country ? countryName(g.country) : "";
  const local = place && typeof g.countryTokens === "number" ? `<span class="chip"><b class="px">${topPct(g.countryTokens)}</b> tokens in ${esc(place)}</span>` : "";
  return `<div class="world"><span class="world-title px">Worldwide</span><span class="world-sub">vs ${int(g.total)} people who shared${place && typeof g.countryTokens === "number" ? ` · ${int(g.countryTotal || 0)} in ${esc(place)}` : ""}</span><div class="chips">${local}${items
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<span class="chip"><b class="px">${topPct(v)}</b> ${k}</span>`)
    .join("")}</div></div>`;
}

function heatSVG(s: Stats) {
  const { cells, monthCols } = buildHeatmap(s);
  const cell = 11, gap = 2, step = cell + gap;
  const rects = cells.map((c) => {
    const tip = c.day ? `${shortDate(c.date)} · ${int(c.day.prompts)} prompts · ${compact(c.day.tokens)} tokens` : `${shortDate(c.date)} · no activity`;
    return `<rect x="${c.col * step}" y="${c.row * step + 16}" width="${cell}" height="${cell}" fill="${RAMP[c.level]}" data-tip="${esc(tip)}"/>`;
  });
  const months = MONTHS.map((m, i) => `<text x="${monthCols[i] * step}" y="10" fill="#5c5c5c" font-size="10">${m}</text>`);
  return `<svg class="heat" viewBox="0 0 ${54 * step} ${7 * step + 16}" role="img" aria-label="Daily activity in ${s.year}">${months.join("")}${rects.join("")}</svg>`;
}

function barsSVG(values: number[], peak: number, tip: (i: number, v: number) => string) {
  const max = Math.max(...values, 1);
  const bw = 10, gap = 2, h = 120;
  return `<svg class="bars" viewBox="0 0 ${values.length * (bw + gap)} ${h}" preserveAspectRatio="none" role="img" aria-label="Prompts by hour">${values
    .map((v, i) => {
      const bh = Math.max(2, (v / max) * (h - 4));
      return `<rect x="${i * (bw + gap)}" y="${h - bh}" width="${bw}" height="${bh}" fill="${i === peak ? ACCENT : "#3d3d3d"}" data-tip="${esc(tip(i, v))}"/>`;
    })
    .join("")}</svg>`;
}

function drawPersona(s: Stats) {
  const cv = $<HTMLCanvasElement>("#persona");
  const { w, h, px } = iconPixels(s.archetype.id, ACCENT);
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;
  for (const d of px) {
    ctx.fillStyle = d.color;
    ctx.fillRect(d.x, d.y, 1, 1);
  }
}

function tooltips() {
  const tip = $("#tip");
  let shown = false;
  document.addEventListener("pointermove", (e) => {
    const el = (e.target as Element).closest?.("[data-tip]");
    if (!el) {
      if (shown) {
        shown = false;
        tip.classList.remove("on");
      }
      return;
    }
    const text = el.getAttribute("data-tip");
    if (tip.textContent !== text) tip.textContent = text;
    tip.style.left = e.clientX + "px";
    tip.style.top = e.clientY + "px";
    if (!shown) {
      shown = true;
      tip.classList.add("on");
    }
  }, { passive: true });
}

function setupPlayer(s: Stats, opts: VideoOptions) {
  const canvas = $<HTMLCanvasElement>("#video");
  const screen = $("#screen");
  const fill = $("#fill");
  const timeEl = $("#time");
  const toggleBtn = $("#toggle");
  const muteBtn = $("#mute");
  const panel = $(".player");
  new ResizeObserver(([entry]) => {
    panel.style.setProperty("--player-height", Math.ceil(entry.contentRect.height) + "px");
  }).observe(panel);
  const player = new Player(canvas, s, opts);
  (window as any).__yearin = player;
  let lastTime = "";
  player.onTick = (t, d) => {
    fill.style.transform = `scaleX(${(t / d).toFixed(4)})`;
    const txt = `${formatTime(t)} / ${formatTime(d)}`;
    if (txt !== lastTime) {
      lastTime = txt;
      timeEl.textContent = txt;
    }
  };
  player.onState = (p) => {
    screen.classList.toggle("playing", p);
    toggleBtn.innerHTML = p ? ICON_PAUSE : ICON_PLAY;
  };
  player.onTick(player.pos, player.tl.duration);
  screen.addEventListener("click", () => player.toggle());
  toggleBtn.addEventListener("click", () => player.toggle());
  muteBtn.addEventListener("click", () => {
    player.setMuted(!player.muted);
    muteBtn.innerHTML = player.muted ? ICON_MUTED : ICON_SOUND;
  });
  const scrub = $("#scrub");
  const seekTo = (e: PointerEvent) => {
    const r = scrub.getBoundingClientRect();
    player.seek(((e.clientX - r.left) / r.width) * player.tl.duration);
  };
  scrub.addEventListener("pointerdown", (e) => {
    scrub.setPointerCapture(e.pointerId);
    seekTo(e);
    const move = (ev: PointerEvent) => seekTo(ev);
    const stop = () => {
      scrub.removeEventListener("pointermove", move);
      scrub.removeEventListener("pointerup", stop);
      scrub.removeEventListener("pointercancel", stop);
    };
    scrub.addEventListener("pointermove", move);
    scrub.addEventListener("pointerup", stop);
    scrub.addEventListener("pointercancel", stop);
  });
  scrub.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") player.seek(player.pos + 2);
    if (e.key === "ArrowLeft") player.seek(player.pos - 2);
  });
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      player.toggle();
    }
  });

  const cost = $<HTMLInputElement>("#optCost");
  const project = $<HTMLInputElement>("#optProject");
  const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="music"]')];
  for (const r of radios) r.checked = r.value === opts.music;
  if (published) {
    cost.closest("label")!.remove();
  }
  cost.checked = opts.showCost;
  project.checked = opts.showProject;
  let blob: Blob | null = null;
  const update = () => {
    opts.showCost = cost.checked;
    opts.showProject = project.checked;
    opts.music = (radios.find((r) => r.checked)?.value as TrackId) || DEFAULT_TRACK;
    storeSet("music", opts.music);
    if (!published) storeSet("cost", opts.showCost ? "1" : "0");
    if (!published) storeSet("project", opts.showProject ? "1" : "0");
    blob = null;
    $("#dlLabel").textContent = "Download video";
    share.hidden = true;
    $("#dlNote").textContent = `1080×1920 MP4${opts.music === "none" ? "" : " with sound"}, rendered by your browser.`;
    player.rebuild();
  };
  cost.addEventListener("change", update);
  project.addEventListener("change", update);
  for (const r of radios) r.addEventListener("change", update);
  if (!s.projects.length) project.closest("label")!.style.display = "none";

  const file = (b: Blob, ext: string) => new File([b], `yearin.ai-${s.year}.${ext}`, { type: b.type });
  const save = (b: Blob, ext: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = `yearin.ai-${s.year}.${ext}`;
    a.style.display = "none";
    document.body.append(a); // Firefox only downloads from a link that is in the page
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  const dl = $<HTMLButtonElement>("#download");
  const share = $<HTMLButtonElement>("#share");
  dl.addEventListener("click", async () => {
    if (blob) return save(blob, "mp4");
    const controls = [dl, cost, project, ...radios];
    for (const control of controls) control.disabled = true;
    if (player.playing) player.pause();
    const label = $("#dlLabel");
    const bar = $("#bar");
    const t0 = performance.now();
    try {
      label.textContent = "Preparing video…";
      const [{ exportMP4 }, music] = await Promise.all([import("../video/export.ts"), player.music]);
      const made = await exportMP4(player.tl, music, (p) => {
        bar.style.width = p * 100 + "%";
        label.textContent = `Rendering ${Math.round(p * 100)}%`;
      });
      blob = made.blob;
      label.textContent = `Download again · ${(blob.size / 1e6).toFixed(1)} MB`;
      // say so when this browser could only make a file that some apps won't play
      const gaps = [
        made.video !== "avc" && `the video is ${made.video.toUpperCase()}, not H.264`,
        opts.music !== "none" && !made.audio && "it has no sound",
        made.audio === "opus" && "the sound is Opus, not AAC",
      ].filter(Boolean);
      if (gaps.length) $("#dlNote").textContent = `This browser can't do better: ${gaps.join(" and ")}. For a file every app plays, export it from Chrome or Edge.`;
      save(blob, "mp4");
      console.info(`yearin.ai: exported in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
      if (navigator.canShare?.({ files: [file(blob, "mp4")] })) share.hidden = false;
    } catch (e: any) {
      label.textContent = e?.message?.slice(0, 60) || "Export failed";
    } finally {
      bar.style.width = "0";
      for (const control of controls) control.disabled = false;
    }
  });
  share.addEventListener("click", () => blob && navigator.share({ files: [file(blob, "mp4")], text: `My ${s.year} in AI. ${s.publicUrl || "https://yearin.ai"}` }).catch(() => {}));
  $("#image").addEventListener("click", () => {
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const summary = player.tl.scenes.find((x) => x.id === "summary");
    player.tl.draw(cv.getContext("2d")!, summary ? summary.end - 0.2 : player.tl.duration - 0.2);
    cv.toBlob((b) => b && save(b, "png"), "image/png");
  });
}

boot();
