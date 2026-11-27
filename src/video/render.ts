// The vibed video: a deterministic function of (stats, options, time) drawn on a 1080×1920 canvas.
// The same code draws the live preview and every exported frame, so what you see is what you download.
import type { Stats } from "../shared/types.ts";
import { compact, int, money, hour12, shortDate, WEEKDAYS, MONTHS, pct, duration as dur } from "../shared/format.ts";
import { ICONS } from "./icons.ts";
import { agentMark, makerMark, markSVG, type Mark } from "../shared/logos.ts";

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const BEAT = 0.5; // 120 BPM: scenes start on beats, counters land on downbeats

export interface VideoOptions {
  handle: string;
  showCost: boolean;
  showProject: boolean;
  /** soundtrack id from music.ts (TRACKS) */
  music: "pixel" | "neon" | "none";
}

type Ctx = CanvasRenderingContext2D;
interface Scene {
  id: string;
  dur: number;
  draw(c: Ctx, t: number): void;
}
export interface Timeline {
  duration: number;
  cues: number[];
  /** each scene with its time range and the accent color it wears */
  scenes: { id: string; start: number; end: number; accent: string }[];
  draw(c: Ctx, t: number): void;
}

const PIXEL = '"Geist Pixel", "Geist Mono", ui-monospace, monospace';
const SANS = 'Geist, "Geist Sans", ui-sans-serif, system-ui, sans-serif';
const X = 96;
const CW = W - X * 2;
const FG = "#ffffff";
const DIM = "#8f8f8f";
const FAINT = "#262626";
// One saturated accent per scene on pure black: only the hero number and the data marks wear it.
export const ACCENTS = ["#ff6b35", "#c6f432", "#38d9ff", "#ff5cd6", "#a78bff", "#ffd23f"];
let ACC = ACCENTS[0];
/** accent at `t` brightness over black (sequential ramp of one hue) */
const shade = (hex: string, t: number) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(20 + (v - 20) * t);
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
};
const ramp = (hex: string) => ["#141414", shade(hex, 0.3), shade(hex, 0.52), shade(hex, 0.76), hex];
// each archetype has its own color (no two alike), picked to match its icon
const ARCHETYPE_COLORS: Record<string, string> = {
  whale: "#3d8bff", // deep blue sea
  streak: "#ff3b3b", // the flame
  polite: "#ff6fae", // the heart
  owl: "#9b7bff", // night
  bird: "#ffd23f", // the sun
  marathon: "#e8b77a", // hourglass sand
  poly: "#38d9ff",
  weekend: "#c6f432",
  boss: "#ff8a2b",
  delegator: "#2de0b4",
  spicy: "#e040fb", // electric
  vibe: "#ffffff",
};
export const archetypeAccent = (id: string) => ARCHETYPE_COLORS[id] || ACCENTS[[...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % ACCENTS.length];

// ── easing & timing ────────────────────────────────────────────────────────────────
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const outCubic = (x: number) => 1 - (1 - x) ** 3;
const outExpo = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ── text ───────────────────────────────────────────────────────────────────────────
function font(c: Ctx, kind: "pixel" | "sans", size: number, weight = 400) {
  c.font = kind === "pixel" ? `${size}px ${PIXEL}` : `${weight} ${size}px ${SANS}`;
}
function fit(c: Ctx, text: string, kind: "pixel" | "sans", max: number, width: number, weight = 400) {
  let size = max;
  font(c, kind, size, weight);
  const w = c.measureText(text).width;
  if (w > width) size = Math.max(24, Math.floor((size * width) / w));
  return size;
}
/** Text that slides up and fades in as p goes 0 → 1. */
function rise(c: Ctx, text: string, x: number, y: number, p: number, o: { kind?: "pixel" | "sans"; size: number; color?: string; weight?: number; align?: CanvasTextAlign }) {
  if (p <= 0) return;
  const e = outCubic(p);
  c.save();
  c.globalAlpha *= e;
  font(c, o.kind || "sans", o.size, o.weight);
  c.fillStyle = o.color || FG;
  c.textAlign = o.align || "left";
  c.textBaseline = "alphabetic";
  c.fillText(text, x, y + (1 - e) * 36);
  c.restore();
}
function wrap(c: Ctx, text: string, width: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? line + " " + w : w;
    if (c.measureText(next).width > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Pixel dissolve: text is rasterized once and cut into blocks on the font's own pixel grid. The blocks appear in a
// pseudo-random sweep, each one showing exactly its piece of that raster (through a clip), so once every block is
// in, the frame already is the finished text, pixel for pixel, and p = 1 has nothing left to change.
// Geist Pixel draws every glyph, and every kerning pair, on a grid of 38/1000 em from the pen and the baseline.
const PIXEL_GRID = 0.038;
const PAD = 2;
interface Glyphs {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  w: number;
  asc: number;
  /** clip rects as [appears at p, x, y, w, h] */
  rects: Float32Array;
}
const glyphCache = new Map<string, Glyphs>();
function glyphs(text: string, size: number, color: string, seed: number): Glyphs {
  const key = text + "|" + size + "|" + color + "|" + seed;
  let g = glyphCache.get(key);
  if (g) return g;
  const probe = makeCanvas(8, 8).getContext("2d") as Ctx;
  font(probe, "pixel", size);
  const m = probe.measureText(text);
  const asc = Math.ceil(m.actualBoundingBoxAscent || size * 0.8);
  const desc = Math.ceil(m.actualBoundingBoxDescent || size * 0.2);
  const w = Math.ceil(m.width) + PAD * 2;
  const h = asc + desc + PAD * 2;
  const base = asc + PAD;
  const cv = makeCanvas(w, h);
  const cx = cv.getContext("2d", { willReadFrequently: true }) as Ctx;
  font(cx, "pixel", size);
  cx.fillStyle = color;
  cx.textBaseline = "alphabetic";
  cx.fillText(text, PAD, base);

  const data = cx.getImageData(0, 0, w, h).data;

  // font pixels on the grid through the pen and the baseline, read at their centres (edges shift a little with the
  // platform's rasterizer: macOS thickens glyphs, so antialiased coverage says nothing reliable about geometry)
  const px = size * PIXEL_GRID;
  const mx = PAD - Math.ceil(PAD / px) * px;
  const my = base - Math.ceil(base / px) * px;
  const mc = Math.ceil((w - mx) / px);
  const mr = Math.ceil((h - my) / px);
  const on = new Uint8Array(mc * mr);
  for (let j = 0; j < mr; j++)
    for (let i = 0; i < mc; i++) {
      const x = clamp(Math.floor(mx + (i + 0.5) * px), 0, w - 1), y = clamp(Math.floor(my + (j + 0.5) * px), 0, h - 1);
      on[j * mc + i] = +(data[((y * w + x) << 2) + 3] > 127);
    }
  // blocks of k × k font pixels, about size/13 across; the ones holding font pixels sweep in
  const k = Math.max(1, Math.round(Math.max(4, size / 13) / px));
  const bc = Math.ceil(mc / k), br = Math.ceil(mr / k);
  const blockOf = (i: number, j: number) => ((j / k) | 0) * bc + ((i / k) | 0);
  const th = new Float32Array(bc * br).fill(2);
  let n = 0;
  const sweep = (b: number) => clamp(hash(n++ * 0.37 + seed) * 0.55 + ((mx + (b % bc) * k * px) / w) * 0.45, 0, 0.999);
  for (let j = 0; j < mr; j++) for (let i = 0; i < mc; i++) if (on[j * mc + i] && th[blockOf(i, j)] > 1) th[blockOf(i, j)] = sweep(blockOf(i, j));
  // every pixel of ink belongs to the nearest font pixel that is on, so a block brings its own antialiased rim and
  // nobody else's; ink with no font pixel around (a fallback font's glyphs) stays with its block
  const owner = new Int32Array(w * h).fill(-1);
  const loose: number[] = [];
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5 - my) / px, j = Math.floor(fy);
    for (let x = 0; x < w; x++) {
      if (!data[((y * w + x) << 2) + 3]) continue;
      const fx = (x + 0.5 - mx) / px, i = Math.floor(fx);
      let best = -1;
      if (on[j * mc + i]) best = blockOf(i, j);
      else
        for (let d = Infinity, dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= mc || jj >= mr || !on[jj * mc + ii]) continue;
            const dd = Math.max(0, ii - fx, fx - ii - 1) ** 2 + Math.max(0, jj - fy, fy - jj - 1) ** 2;
            if (dd < d) (d = dd), (best = blockOf(ii, jj));
          }
      if (best < 0) loose.push((best = blockOf(i, j)));
      owner[y * w + x] = best;
    }
  }
  // a block with only loose ink comes in with its first neighbouring block
  for (const b of loose) {
    if (th[b] <= 1) continue;
    const bi = b % bc, bj = (b / bc) | 0;
    let t = 2;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ii = bi + di, jj = bj + dj;
        if (ii >= 0 && jj >= 0 && ii < bc && jj < br && (di || dj)) t = Math.min(t, th[jj * bc + ii]);
      }
    th[b] = t <= 1 ? t : sweep(b);
  }
  // clip rects: each row's runs of one owner (empty pixels go with either side), stacked while they repeat
  const rects: number[] = [];
  let above = new Map<string, number>();
  for (let y = 0; y < h; y++) {
    const here = new Map<string, number>();
    for (let x = 0; x < w; ) {
      const o = owner[y * w + x];
      if (o < 0) {
        x++;
        continue;
      }
      let e = x + 1, last = x;
      for (; e < w && (owner[y * w + e] === o || owner[y * w + e] < 0); e++) if (owner[y * w + e] === o) last = e;
      const key = x + "," + last + "," + o;
      const r = above.get(key);
      if (r === undefined) here.set(key, rects.push(th[o], x, y, last + 1 - x, 1) - 5);
      else {
        rects[r + 4]++;
        here.set(key, r);
      }
      x = e;
    }
    above = here;
  }
  g = { canvas: cv, w, asc: base, rects: new Float32Array(rects) };
  glyphCache.set(key, g);
  if (glyphCache.size > 300) glyphCache.delete(glyphCache.keys().next().value!);
  return g;
}
function pixelText(c: Ctx, text: string, x: number, y: number, size: number, p: number, o: { color?: string; align?: "left" | "center" | "right"; seed?: number } = {}) {
  if (p <= 0 || !text) return;
  // Rasterized at the canvas's own resolution and drawn on whole device pixels, so nothing is resampled: the frames
  // of the sweep and the finished text are composed the same way at any player size (a scaled drawImage is not,
  // clipped or not, or once the browser caches the raster on the GPU). The player only ever scales uniformly.
  const t = c.getTransform();
  const s = t.a || 1;
  const g = glyphs(text, Math.round(size * s * 100) / 100, o.color || FG, o.seed || 1);
  const tw = (g.w - PAD * 2) / s;
  const pen = o.align === "center" ? x - tw / 2 : o.align === "right" ? x - tw - PAD : x + PAD;
  const left = Math.round(pen * s + t.e) - PAD;
  const top = Math.round(y * t.d + t.f) - g.asc;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (p < 1) {
    // one path for all the blocks in: their union has no seams between neighbours
    const r = g.rects;
    let shown = 0;
    c.beginPath();
    for (let i = 0; i < r.length; i += 5)
      if (r[i] < p) {
        c.rect(left + r[i + 1], top + r[i + 2], r[i + 3], r[i + 4]);
        shown++;
      }
    if (shown) c.clip();
    else return c.restore();
  }
  c.drawImage(g.canvas as CanvasImageSource, left, top);
  c.restore();
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return cv;
}

// ── shared pieces ──────────────────────────────────────────────────────────────────
let dots: HTMLCanvasElement | OffscreenCanvas | null = null;
function background(c: Ctx) {
  c.fillStyle = "#000";
  c.fillRect(0, 0, W, H);
  if (!dots) {
    dots = makeCanvas(W, H);
    const d = dots.getContext("2d") as Ctx;
    d.fillStyle = "#121212";
    for (let y = 18; y < H; y += 36) for (let x = 18; x < W; x += 36) d.fillRect(x, y, 2, 2);
  }
  c.drawImage(dots as CanvasImageSource, 0, 0);
}

function label(c: Ctx, text: string, y: number, p: number) {
  rise(c, text, X, y, p, { size: 50, color: DIM, weight: 450 });
}
/** A huge pixel number that counts up. */
function bigNumber(c: Ctx, text: string, y: number, p: number, max = 300) {
  const size = fit(c, text, "pixel", max, CW);
  pixelText(c, text, X - 6, y, size, p < 1 ? Math.min(1, p * 1.6) : 1, { seed: text.length, color: ACC });
}

function heatmap(c: Ctx, s: Stats, x: number, y: number, cell: number, gap: number, reveal: number, highlight = 0) {
  const year = s.year;
  const start = new Date(year, 0, 1);
  const offset = start.getDay();
  const days = new Map(s.days.map((d) => [d.date, d.prompts * 4 + d.messages * 0.2 + d.tokens / 2e6]));
  const vals = [...days.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const q = (f: number) => vals[Math.floor((vals.length - 1) * f)] || 0;
  const qs = [q(0.25), q(0.5), q(0.8)];
  const total = new Date(year, 11, 31).getTime() - start.getTime();
  const step = cell + gap;
  const cols = 53;
  const streak = s.streak;
  const colors = ramp(ACC);
  for (let i = 0; i <= total / 86400000 + 0.5; i++) {
    const d = new Date(year, 0, 1 + i);
    const k = `${year}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const idx = i + offset;
    const col = Math.floor(idx / 7), row = idx % 7;
    if (col / cols > reveal) continue;
    const v = days.get(k) || 0;
    const level = v <= 0 ? 0 : v <= qs[0] ? 1 : v <= qs[1] ? 2 : v <= qs[2] ? 3 : 4;
    c.fillStyle = colors[level];
    c.fillRect(x + col * step, y + row * step, cell, cell);
    if (highlight > 0 && streak.longest > 1 && k >= streak.start && k <= streak.end) {
      c.save();
      c.globalAlpha = highlight;
      c.strokeStyle = FG;
      c.lineWidth = 2;
      c.strokeRect(x + col * step - 2, y + row * step - 2, cell + 4, cell + 4);
      c.restore();
    }
  }
}

function drawIcon(c: Ctx, id: string, cx: number, cy: number, px: number, p: number) {
  const rows = ICONS[id] || ICONS.vibe;
  const n = rows.length;
  const left = cx - (rows[0].length * px) / 2, top = cy - (n * px) / 2;
  c.fillStyle = ACC;
  for (let r = 0; r < n; r++)
    for (let k = 0; k < rows[r].length; k++) {
      if (rows[r][k] !== "1") continue;
      const th = hash(r * 31 + k) * 0.6 + (r / n) * 0.4;
      if (th > p) continue;
      c.fillRect(left + k * px, top + r * px, px - 2, px - 2);
    }
}

// Brand marks: SVGs rasterized once (white), drawn like any image. Monogram when there is no logo.
const marks = new Map<string, HTMLImageElement>();
async function loadMarks(list: (Mark | null)[]) {
  await Promise.all(
    list.map(async (m) => {
      if (!m || !m.svg || marks.has(m.key) || typeof Image === "undefined") return;
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markSVG(m, m.color, 256));
      try {
        await img.decode();
        marks.set(m.key, img);
      } catch {}
    }),
  );
}
function drawMark(c: Ctx, m: Mark | null, x: number, y: number, size: number, p: number) {
  if (!m || p <= 0) return;
  const e = outCubic(p);
  c.save();
  c.globalAlpha *= e;
  const yy = y + (1 - e) * 24;
  const img = marks.get(m.key);
  if (img) c.drawImage(img, x, yy, size, size);
  else {
    c.strokeStyle = m.color;
    c.lineWidth = Math.max(2, size / 20);
    c.strokeRect(x + 1, yy + 1, size - 2, size - 2);
    font(c, "pixel", Math.round(size * 0.62));
    c.fillStyle = m.color;
    c.textAlign = "center";
    c.fillText(m.letter, x + size / 2, yy + size * 0.74);
  }
  c.restore();
}

/** A mark sized to a line of text and centered on its capitals; returns how far the text must move right. */
function markBeside(c: Ctx, m: Mark | null, x: number, baseline: number, textSize: number, p: number, scale = 1.05) {
  if (!m) return 0;
  const size = Math.round(textSize * scale);
  drawMark(c, m, x, baseline - textSize * 0.36 - size / 2, size, p);
  return size + Math.round(textSize * 0.42);
}

// ── scenes ─────────────────────────────────────────────────────────────────────────
function scenes(s: Stats, o: VideoOptions): Scene[] {
  const t = s.totals;
  const list: Scene[] = [];

  list.push({
    id: "intro",
    dur: 3,
    draw(c, tt) {
      // pixel noise that settles into the wordmark
      const settle = seg(tt, 0, 1.1);
      c.fillStyle = "#1f1f1f";
      for (let i = 0; i < 260; i++) {
        const life = hash(i * 7.1);
        if (life < settle) continue;
        const x = Math.floor(hash(i * 3.3 + Math.floor(tt * 10) * 0.01) * 45) * 24;
        const y = Math.floor(hash(i * 5.7 + Math.floor(tt * 10) * 0.013) * 80) * 24;
        c.fillRect(x, y, 22, 22);
      }
      pixelText(c, "vibed", W / 2, 960, 250, seg(tt, 0.1, 1.0), { align: "center", seed: 3 });
      pixelText(c, String(s.year), W / 2, 1110, 110, seg(tt, 0.7, 1.4), { align: "center", color: ACC, seed: 9 });
      rise(c, "Your year with AI coding agents", W / 2, 1240, seg(tt, 1.2, 1.8), { size: 46, color: DIM, align: "center" });
      rise(c, "npx vibed", W / 2, 1790, seg(tt, 1.7, 2.3), { kind: "pixel", size: 38, color: "#5a5a5a", align: "center" });
    },
  });

  list.push({
    id: "tokens",
    dur: 4,
    draw(c, tt) {
      // token rain in the background, denser the more you burned
      const density = clamp(Math.log10(Math.max(10, t.tokens)) / 11, 0.2, 1);
      c.fillStyle = shade(ACC, 0.22);
      for (let i = 0; i < 70 * density; i++) {
        const sx = Math.floor(hash(i * 1.7) * 30) * 36 + 18;
        const speed = 200 + hash(i * 9.1) * 500;
        const y = ((hash(i * 4.3) * H + tt * speed) % (H + 200)) - 100;
        for (let k = 0; k < 4; k++) c.fillRect(sx, y - k * 36, 14, 14);
      }
      label(c, "This year your agents processed", 690, seg(tt, 0, 0.5));
      const v = t.tokens * outExpo(seg(tt, 0.2, 2.0));
      bigNumber(c, compact(v), 1000, seg(tt, 0.2, 0.6));
      rise(c, "tokens", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      const wap = t.tokens / 780_000;
      if (wap >= 1) rise(c, `That's War and Peace ${compact(wap)} times over.`, X, 1230, seg(tt, 1.7, 2.3), { size: 42, color: DIM });
      // where the tokens went
      const p = outCubic(seg(tt, 2.2, 3.0));
      if (p > 0) {
        const parts = [
          ["read from cache", t.cacheRead],
          ["written by AI", t.output],
          ["sent fresh", t.input + t.cacheWrite],
        ] as const;
        let x = X;
        const y = 1360;
        parts.forEach(([, val], i) => {
          const w = Math.max(8, (val / Math.max(1, t.tokens)) * CW * p - 4);
          c.fillStyle = [ACC, "#8a8a8a", "#3d3d3d"][i];
          c.fillRect(x, y, w, 22);
          x += w + 4;
        });
        const novels = t.output / 120_000;
        rise(c, `${pct(t.cacheRead / Math.max(1, t.tokens))} read from cache`, X, 1450, seg(tt, 2.4, 2.9), { size: 38, color: DIM });
        rise(c, novels >= 1 ? `${compact(t.output)} written by AI ≈ ${compact(novels)} novels` : `${compact(t.output)} tokens written by AI`, X, 1510, seg(tt, 2.6, 3.1), { size: 38, color: DIM });
      }
    },
  });

  if (o.showCost && t.cost >= 1) {
    const models = s.models.filter((m) => m.cost > 0).slice(0, 3);
    list.push({
      id: "cost",
      dur: 3.5,
      draw(c, tt) {
        label(c, "At API list prices, that's", 690, seg(tt, 0, 0.5));
        bigNumber(c, money(t.cost * outExpo(seg(tt, 0.2, 1.8))), 1000, seg(tt, 0.2, 0.6));
        rise(c, "worth of tokens", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
        const maxCost = models[0]?.cost || 1;
        models.forEach((m, i) => {
          const p = outCubic(seg(tt, 1.2 + i * 0.25, 2.0 + i * 0.25));
          if (p <= 0) return;
          const y = 1290 + i * 130;
          const off = markBeside(c, makerMark(m.id), X, y, 44, p);
          rise(c, m.name, X + off, y, p, { size: 44, weight: 500 });
          rise(c, money(m.cost), W - X, y, p, { kind: "pixel", size: 46, align: "right", color: DIM });
          c.fillStyle = makerMark(m.id)?.color || (i === 0 ? ACC : "#5a5a5a");
          c.globalAlpha = i === 0 ? 1 : 0.75;
          c.fillRect(X, y + 26, Math.max(6, (m.cost / maxCost) * CW * p), 12);
          c.globalAlpha = 1;
        });
      },
    });
  }

  list.push({
    id: "days",
    dur: 4,
    draw(c, tt) {
      label(c, "You showed up on", 690, seg(tt, 0, 0.5));
      bigNumber(c, String(Math.round(t.activeDays * outExpo(seg(tt, 0.2, 1.4)))), 1000, seg(tt, 0.2, 0.6));
      rise(c, t.activeDays === 1 ? "day" : "days", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      heatmap(c, s, X, 1240, 15, 2, inOut(seg(tt, 0.6, 2.0)), seg(tt, 2.2, 2.6));
      // month ticks
      c.save();
      c.globalAlpha = seg(tt, 1.2, 1.8);
      font(c, "sans", 24);
      c.fillStyle = "#5c5c5c";
      for (let m = 0; m < 12; m += 3) c.fillText(MONTHS[m], X + Math.floor((new Date(s.year, m, 1).getTime() - new Date(s.year, 0, 1).getTime()) / 86400000 / 7) * 17, 1400);
      c.restore();
      if (s.streak.longest > 1) rise(c, `Longest streak · ${s.streak.longest} days in a row`, X, 1510, seg(tt, 2.3, 2.8), { size: 42 });
      if (s.busiestDay) rise(c, `Busiest day · ${shortDate(s.busiestDay.date)} (${int(s.busiestDay.prompts)} prompts)`, X, 1575, seg(tt, 2.5, 3.0), { size: 42, color: DIM });
    },
  });

  if (s.peakHour >= 0) {
    list.push({
      id: "hours",
      dur: 3.5,
      draw(c, tt) {
        label(c, "Your peak hour", 690, seg(tt, 0, 0.5));
        bigNumber(c, hour12(s.peakHour), 1000, seg(tt, 0.2, 0.7));
        const max = Math.max(...s.hours, 1);
        const bw = CW / 24;
        const base = 1440;
        for (let h = 0; h < 24; h++) {
          const p = outCubic(seg(tt, 0.4 + h * 0.03, 1.2 + h * 0.03));
          const bh = Math.max(4, (s.hours[h] / max) * 280 * p);
          c.fillStyle = h === s.peakHour ? ACC : h < 5 ? shade(ACC, 0.4) : "#363636";
          c.fillRect(X + h * bw + 3, base - bh, bw - 6, bh);
        }
        c.save();
        c.globalAlpha = seg(tt, 0.8, 1.3);
        font(c, "sans", 26);
        c.fillStyle = "#5c5c5c";
        ["12 AM", "6 AM", "12 PM", "6 PM"].forEach((l, i) => c.fillText(l, X + i * 6 * bw + 3, base + 46));
        c.restore();
        const line =
          s.nightShare >= 0.08
            ? `${pct(s.nightShare)} of your prompts came after midnight.`
            : s.weekendShare >= 0.25
              ? `${pct(s.weekendShare)} of your prompts happened on weekends.`
              : `${WEEKDAYS[s.favoriteWeekday]}s were your most productive days.`;
        rise(c, line, X, 1600, seg(tt, 1.5, 2.0), { size: 42, color: DIM });
      },
    });
  }

  const multi = s.agents.length > 1;
  const rows = multi
    ? s.agents.slice(0, 5).map((a) => ({ name: a.name, mark: agentMark(a.id, a.name) as Mark | null, value: a.tokens || a.prompts, show: a.tokens ? compact(a.tokens) : int(a.prompts) + " prompts" }))
    : s.models.slice(0, 5).map((m) => ({ name: m.name, mark: makerMark(m.id), value: m.tokens, show: compact(m.tokens) }));
  if (rows.length) {
    const fav = s.models[0];
    list.push({
      id: "crew",
      dur: 4,
      draw(c, tt) {
        label(c, multi ? `Your crew · ${s.agents.length} agents` : `You and ${s.agents[0].name}`, 640, seg(tt, 0, 0.5));
        const max = Math.max(...rows.map((r) => r.value), 1);
        rows.forEach((r, i) => {
          const p = outCubic(seg(tt, 0.25 + i * 0.18, 0.9 + i * 0.18));
          if (p <= 0) return;
          const y = 790 + i * 150;
          const off = markBeside(c, r.mark, X, y, 54, p);
          rise(c, r.name, X + off, y, p, { size: 54, weight: 500 });
          rise(c, r.show, W - X, y, p, { kind: "pixel", size: 54, align: "right", color: i === 0 ? ACC : DIM });
          // each bar wears its brand's color
          c.fillStyle = r.mark?.color || (i === 0 ? ACC : "#4a4a4a");
          c.globalAlpha = i === 0 ? 1 : 0.75;
          c.fillRect(X, y + 30, Math.max(8, (r.value / max) * CW * p), 14);
          c.globalAlpha = 1;
        });
        if (fav && multi) {
          const maker = makerMark(fav.id);
          rise(c, "Favorite model", X, 1590, seg(tt, 1.6, 2.1), { size: 42, color: DIM });
          const size = fit(c, fav.name, "pixel", 120, CW - 150);
          const off = markBeside(c, maker, X, 1730, size, seg(tt, 1.7, 2.3), 0.95);
          pixelText(c, fav.name, X - 4 + off, 1730, size, seg(tt, 1.8, 2.6), { seed: 5 });
          rise(c, `${maker?.name ? "by " + maker.name + " · " : ""}${pct(fav.tokens / Math.max(1, t.tokens))} of all your tokens`, X, 1810, seg(tt, 2.3, 2.8), { size: 38, color: DIM });
        } else if (fav) {
          rise(c, `${int(t.prompts)} prompts · ${int(t.sessions)} sessions`, X, 1650, seg(tt, 1.6, 2.1), { size: 42, color: DIM });
        }
      },
    });
  }

  const tools = s.tools.slice(0, 3);
  const lines = t.linesAdded;
  list.push({
    id: "craft",
    dur: 4,
    draw(c, tt) {
      if (lines > 0) {
        label(c, "Your agents wrote", 690, seg(tt, 0, 0.5));
        bigNumber(c, int(lines * outExpo(seg(tt, 0.2, 1.8))), 1000, seg(tt, 0.2, 0.6));
        rise(c, "lines of code", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      } else {
        label(c, "Your agents ran", 690, seg(tt, 0, 0.5));
        bigNumber(c, int(t.toolCalls * outExpo(seg(tt, 0.2, 1.8))), 1000, seg(tt, 0.2, 0.6));
        rise(c, "tool calls", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      }
      const langs = s.languages.slice(0, 3).map((l) => l.name);
      let y = 1250;
      if (langs.length) {
        rise(c, `Mostly ${langs.join(", ").replace(/, ([^,]*)$/, " and $1")}`, X, y, seg(tt, 1.2, 1.7), { size: 42, color: DIM });
        y += 70;
      }
      if (o.showProject && s.projects[0]) {
        rise(c, `Most time in ${s.projects[0].name}`, X, y, seg(tt, 1.4, 1.9), { size: 42, color: DIM });
        y += 70;
      }
      tools.forEach((tool, i) => {
        const p = seg(tt, 1.7 + i * 0.2, 2.3 + i * 0.2);
        const yy = Math.max(y + 60, 1440) + i * 110;
        rise(c, tool.name, X, yy, p, { size: 50, weight: 500 });
        rise(c, "×" + int(tool.count), W - X, yy, p, { kind: "pixel", size: 56, align: "right", color: i === 0 ? ACC : DIM });
      });
    },
  });

  const w = s.words;
  const habits: [number, string][] = [];
  if (w.interrupts) habits.push([w.interrupts, w.interrupts === 1 ? "time you hit stop mid-answer" : "times you hit stop mid-answer"]);
  if (w.please + w.thanks) habits.push([w.please + w.thanks, "pleases and thank-yous"]);
  if (w.swears) habits.push([w.swears, w.swears === 1 ? "swear word. Just one." : "swear words. They had it coming."]);
  if (w.why) habits.push([w.why, "times you asked “why?”"]);
  if (w.absolutelyRight) habits.push([w.absolutelyRight, "times you were “absolutely right”"]);
  if (w.fix) habits.push([w.fix, "times you asked for a fix"]);
  const picked = habits.slice(0, 4);
  if (picked.length || s.favoritePrompt) {
    list.push({
      id: "habits",
      dur: 4.5,
      draw(c, tt) {
        label(c, "Your habits", 520, seg(tt, 0, 0.5));
        picked.forEach(([n, text], i) => {
          const p = seg(tt, 0.3 + i * 0.5, 0.8 + i * 0.5);
          const y = 700 + i * 190;
          pixelText(c, int(n), X - 4, y + 20, 110, p * 1.5, { seed: i + 2, color: ACCENTS[(i + 1) % ACCENTS.length] });
          rise(c, text, X, y + 90, p, { size: 40, color: DIM });
        });
        if (s.favoritePrompt) {
          const p = seg(tt, 0.3 + picked.length * 0.5, 0.8 + picked.length * 0.5);
          const y = 700 + picked.length * 190;
          const q = `“${s.favoritePrompt.text}”`;
          const size = fit(c, q, "pixel", 96, CW);
          pixelText(c, q, X - 4, y + 20, size, p * 1.5, { seed: 11 });
          rise(c, `your catchphrase · typed ${int(s.favoritePrompt.count)} times`, X, y + 90, p, { size: 40, color: DIM });
        }
      },
    });
  }

  const a = s.archetype;
  list.push({
    id: "archetype",
    dur: 3.5,
    draw(c, tt) {
      // burst of pixels from the icon
      const burst = seg(tt, 0.15, 1.4);
      if (burst > 0 && burst < 1) {
        c.fillStyle = shade(ACC, 0.35);
        for (let i = 0; i < 90; i++) {
          const ang = hash(i * 2.1) * Math.PI * 2;
          const r = 150 + outCubic(burst) * (300 + hash(i * 5.3) * 600);
          const x = W / 2 + Math.cos(ang) * r, y = 820 + Math.sin(ang) * r;
          c.globalAlpha = 1 - burst;
          c.fillRect(Math.round(x / 12) * 12, Math.round(y / 12) * 12, 18, 18);
        }
        c.globalAlpha = 1;
      }
      rise(c, "Your vibe this year", W / 2, 560, seg(tt, 0, 0.5), { size: 48, color: DIM, align: "center" });
      drawIcon(c, a.id, W / 2, 820, 32, seg(tt, 0.1, 0.9));
      const title = a.title.toUpperCase();
      const size = fit(c, title, "pixel", 132, CW + 40);
      pixelText(c, title, W / 2, 1180, size, seg(tt, 0.6, 1.5), { align: "center", seed: 21, color: ACC });
      font(c, "sans", 44);
      const l = wrap(c, a.line, CW - 40);
      l.forEach((ln, i) => rise(c, ln, W / 2, 1300 + i * 62, seg(tt, 1.3 + i * 0.1, 1.9 + i * 0.1), { size: 44, color: DIM, align: "center" }));
    },
  });

  list.push({
    id: "summary",
    dur: 5,
    draw(c, tt) {
      pixelText(c, "vibed", X - 4, 250, 96, seg(tt, 0, 0.5), { seed: 1 });
      rise(c, String(s.year), W - X, 250, seg(tt, 0.1, 0.5), { kind: "pixel", size: 96, align: "right", color: DIM });
      c.fillStyle = FAINT;
      c.fillRect(X, 300, CW * outCubic(seg(tt, 0.2, 0.7)), 2);
      const title = a.title;
      const ts = fit(c, title, "pixel", 84, CW);
      pixelText(c, title, X - 2, 420, ts, seg(tt, 0.3, 0.9), { seed: 4, color: ACC });
      const top = multi ? s.agents[0]?.name : s.models[0]?.name;
      const topMark = multi ? (s.agents[0] ? agentMark(s.agents[0].id, s.agents[0].name) : null) : s.models[0] ? makerMark(s.models[0].id) : null;
      const cells: [string, string][] = [
        ["Tokens", compact(t.tokens)],
        [o.showCost && t.cost >= 1 ? "API value" : "Sessions", o.showCost && t.cost >= 1 ? money(t.cost) : int(t.sessions)],
        ["Prompts", compact(t.prompts)],
        ["Active days", String(t.activeDays)],
        ["Peak hour", hour12(s.peakHour)],
        [multi ? "Top agent" : "Top model", top || "—"],
      ];
      cells.forEach(([k, v], i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const x = X + col * (CW / 2 + 10);
        const y = 560 + row * 230;
        const p = seg(tt, 0.5 + i * 0.12, 1.0 + i * 0.12);
        rise(c, k, x, y, p, { size: 34, color: DIM });
        const logo = i === 5 ? topMark : null;
        const size = fit(c, v, "pixel", 104, CW / 2 - 30 - (logo ? 90 : 0));
        const off = markBeside(c, logo, x, y + 120, size, p);
        pixelText(c, v, x - 3 + off, y + 120, size, p * 1.4, { seed: i + 30 });
      });
      heatmap(c, s, X, 1290, 15, 2, inOut(seg(tt, 1.2, 2.2)));
      const extra = [
        s.streak.longest > 1 ? `${s.streak.longest}-day streak` : "",
        lines > 0 ? `${compact(lines)} lines` : "",
        s.longestSession ? `longest run ${dur(s.longestSession.ms)}` : "",
      ].filter(Boolean);
      rise(c, extra.join("  ·  "), X, 1490, seg(tt, 1.6, 2.1), { size: 36, color: DIM });
      c.fillStyle = FAINT;
      c.fillRect(X, 1640, CW * outCubic(seg(tt, 1.8, 2.3)), 2);
      if (o.handle) rise(c, o.handle.startsWith("@") ? o.handle : "@" + o.handle, X, 1740, seg(tt, 2.0, 2.5), { kind: "pixel", size: 50 });
      rise(c, "npx vibed", W - X, 1740, seg(tt, 2.1, 2.6), { kind: "pixel", size: 50, align: "right", color: DIM });
    },
  });
  return list;
}

// ── timeline ───────────────────────────────────────────────────────────────────────
const WIPE = 0.22;

export function buildTimeline(s: Stats, o: VideoOptions): Timeline {
  const list = scenes(s, o);
  let acc = 0;
  const placed = list.map((sc) => {
    const start = acc;
    acc += sc.dur;
    return { scene: sc, start, end: acc };
  });
  const duration = acc;
  const cues = placed.map((p) => p.start);
  const cellCols = 18, cellRows = 32, cw = W / cellCols, ch = H / cellRows;
  const order = new Float32Array(cellCols * cellRows);
  const accentOf = (idx: number) => {
    const id = placed[idx].scene.id;
    if (id === "archetype" || id === "summary") return archetypeAccent(s.archetype.id);
    const own = archetypeAccent(s.archetype.id);
    const pool = ACCENTS.filter((c) => c !== own);
    return pool[idx % pool.length];
  };
  const draws = (c: Ctx, idx: number, t: number) => {
    const p = placed[idx];
    ACC = accentOf(idx);
    p.scene.draw(c, Math.max(0, Math.min(p.scene.dur, t - p.start)));
  };
  return {
    duration,
    cues,
    scenes: placed.map((p, i) => ({ id: p.scene.id, start: p.start, end: p.end, accent: accentOf(i) })),
    draw(c, t) {
      t = clamp(t, 0, duration - 1e-6);
      background(c);
      let i = placed.findIndex((p) => t < p.end);
      if (i < 0) i = placed.length - 1;
      const next = placed[i + 1];
      const prev = placed[i - 1];
      // pixel wipe across each boundary: old scene, then the new one inside the revealed cells
      let boundary = -1, from = -1, to = -1;
      if (next && t > next.start - WIPE) (boundary = next.start), (from = i), (to = i + 1);
      else if (prev && t < placed[i].start + WIPE) (boundary = placed[i].start), (from = i - 1), (to = i);
      if (boundary >= 0) {
        const f = (t - (boundary - WIPE)) / (2 * WIPE);
        const kind = to % 3;
        for (let r = 0; r < cellRows; r++)
          for (let k = 0; k < cellCols; k++) {
            const n = hash(r * 19 + k * 7 + to) * 0.25;
            order[r * cellCols + k] =
              kind === 0 ? ((k / cellCols) * 0.4 + (r / cellRows) * 0.6) * 0.75 + n : kind === 1 ? (r / cellRows) * 0.75 + n : hash(r * 13 + k) * 0.75 + n * 0.3;
          }
        draws(c, from, t);
        c.save();
        c.beginPath();
        for (let q = 0; q < order.length; q++) if (order[q] < f) c.rect((q % cellCols) * cw, Math.floor(q / cellCols) * ch, cw + 0.5, ch + 0.5);
        c.clip();
        background(c);
        draws(c, to, t);
        c.restore();
        c.fillStyle = accentOf(to);
        for (let q = 0; q < order.length; q++) {
          const d = f - order[q];
          if (d > 0 && d < 0.09) c.fillRect((q % cellCols) * cw + 2, Math.floor(q / cellCols) * ch + 2, cw - 4, ch - 4);
        }
      } else draws(c, i, t);

      // story-style progress at the top
      const n = placed.length;
      const gap = 10;
      const sw = (CW - gap * (n - 1)) / n;
      for (let k = 0; k < n; k++) {
        const p = placed[k];
        const fill = clamp((t - p.start) / (p.end - p.start));
        c.fillStyle = "#2b2b2b";
        c.fillRect(X + k * (sw + gap), 64, sw, 6);
        if (fill > 0) {
          c.fillStyle = FG;
          c.fillRect(X + k * (sw + gap), 64, sw * fill, 6);
        }
      }
      const id = placed[i].scene.id;
      if (id !== "intro" && id !== "summary") {
        font(c, "pixel", 34);
        c.fillStyle = "#6a6a6a";
        c.textAlign = "left";
        c.fillText("vibed", X, 140);
        c.textAlign = "right";
        c.fillText(String(s.year), W - X, 140);
        c.textAlign = "left";
      }
    },
  };
}

/** Fonts and every brand mark the video can show, so frames draw synchronously afterwards. */
export async function loadAssets(s: Stats, base = "") {
  await Promise.all([loadFonts(base), loadMarks([...s.agents.map((a) => agentMark(a.id, a.name)), ...s.models.map((m) => makerMark(m.id))])]);
}

export async function loadFonts(base = "") {
  const faces = [
    new FontFace("Geist Pixel", `url(${base}fonts/GeistPixel-Square.woff2)`, { weight: "400 700" }),
    new FontFace("Geist", `url(${base}fonts/Geist-Variable.woff2)`, { weight: "100 900" }),
  ];
  await Promise.all(
    faces.map(async (f) => {
      try {
        document.fonts.add(await f.load());
      } catch {}
    }),
  );
  glyphCache.clear();
}
