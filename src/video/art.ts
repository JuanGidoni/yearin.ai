// Miniature pixel landscapes. Work in a 180px-wide buffer so a pixel is exactly 6×6 in the MP4.
// Every position comes from the local scene clock, including particles and parallax when seeking.
import { shade } from "../shared/format.ts";
import { iconInks } from "./icons.ts";

type Ctx = CanvasRenderingContext2D;
const white = "#ffffff", black = "#000000";
const { sin, cos, PI, round, abs, sqrt } = Math;
const hash = (i: number) => {
  const x = sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const unit = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - (1 - unit(x)) ** 3;
const horizonY = 88;
let layer: Ctx;
let reflection: Ctx;

function buffer(height: number) {
  const canvas = typeof OffscreenCanvas === "undefined" ? document.createElement("canvas") : new OffscreenCanvas(180, height);
  canvas.width = 180;
  canvas.height = height;
  return canvas.getContext("2d") as Ctx;
}

function rect(ink: string, x: number, y: number, w = 1, h = 1, opacity = 1) {
  layer.globalAlpha = unit(opacity);
  layer.fillStyle = ink;
  layer.fillRect(round(x), round(y), round(w), round(h));
}
function star(x: number, y: number, ink: string, r: number) {
  rect(ink, x - r, y, 2 * r + 1);
  rect(ink, x, y - r, 1, 2 * r + 1);
  if (r >= 3) rect(ink, x - 1, y - 1, 3, 3);
  rect(white, x, y);
}

function sky(t: number, ink: string, horizon: boolean) {
  const glow = layer.createRadialGradient(90, 0, 0, 90, 0, horizon ? 88 : 48);
  glow.addColorStop(0, ink);
  glow.addColorStop(1, ink + "00");
  layer.globalAlpha = horizon ? 0.32 : 0.15;
  layer.fillStyle = glow;
  layer.fillRect(0, -horizonY, 180, 160);
  if (horizon) {
    // Comets fade in and leave the frame before the next pass.
    for (let i = 0; i < 2; i++) {
      const travel = (t + i * 1.4) % 3;
      for (let j = 0; j < 20; j++) {
        const x = 68 + i * 105 - travel * 92 + j;
        const y = -62 + travel * 38 - j * 0.4;
        rect(j < 3 ? white : ink, x, y, 1, 1, unit(travel * 4) * (1 - j / 20) ** 2);
      }
    }
  }
  const height = horizon ? 66 : 31;
  for (let i = 1; i < 95; i++) {
    const x = hash(i) * 180, y = (hash(i + 100) - (horizon ? 1 : 0.5)) * height * (horizon ? 1 : 2);
    const pulse = (sin(t * 3 + i * 7) + 1) * 0.5;
    const alpha = pulse * unit((height - abs(y)) / 12);
    if (i % 7 === 0 && alpha > 0.55) star(x, y, ink, round((alpha - 0.55) * 5));
    else rect(i % 3 ? ink : white, x, y, 1, 1, alpha * 0.8);
  }
}

// A ridge moves in whole pixels, at most five times per second. Reuse its
// raster between steps. Keep only the current frame of each parallax plane.
const ridges: { ctx: Ctx; step: number; face: string; rim: string }[] = [];
function ridge(k: number, step: number, face: string, rim: string) {
  let cached = ridges[k];
  if (!cached) cached = ridges[k] = { ctx: buffer(64), step: NaN, face, rim };
  const { ctx } = cached;
  if (step !== cached.step || face !== cached.face || rim !== cached.rim) {
    ctx.clearRect(0, 0, 180, 64);
    for (let x = 0; x < 180; x++) {
      const u = x + k * 42 + step;
      const d = abs(x - 90) / 90;
      const profile = abs(sin(u * 0.061) + 0.38 * sin(u * 0.16)) * 14 + sin(u * 0.51) * 2;
      const h = Math.max(1, round(7 - k * 4 + d * 12 + profile * (d + 0.18)));
      ctx.globalAlpha = 1;
      ctx.fillStyle = face;
      ctx.fillRect(x, 64 - h, 1, h);
      ctx.globalAlpha = unit(0.22 + 0.25 * sin(u * 0.4));
      ctx.fillStyle = rim;
      const edge = round(1 + hash(u) * 2);
      ctx.fillRect(x, 64 - h, 1, edge);
    }
    cached.step = step;
    cached.face = face;
    cached.rim = rim;
  }
  layer.globalAlpha = 1;
  layer.drawImage(ctx.canvas, 0, -64);
}

// Mirror the visible sky, including the silhouettes blocking the sun. Sample from a
// separate buffer so painting a ripple never copies pixels from an earlier ripple.
function water(t: number, depth: number, skyHeight: number) {
  const source = reflection ??= buffer(56);
  source.clearRect(0, 0, 180, skyHeight);
  source.drawImage(layer.canvas, 0, horizonY - skyHeight, 180, skyHeight, 0, 0, 180, skyHeight);
  layer.clearRect(0, 0, 180, 160 - horizonY);
  for (let y = 0; y < depth; y++) {
    const d = y / depth;
    const wave = sin(1.7 * y - 3 * t) + 0.6 * sin(y * 3.2 + t * 2);
    const shift = round((1 + d * 6) * wave);
    const row = Math.max(0, skyHeight - 1 - round(d * skyHeight + d * wave * 2));
    const fade = 1 - d * d;
    layer.globalAlpha = fade * (0.48 + 0.27 * hash(y) + 0.14 * wave);
    layer.drawImage(source.canvas, 0, row, 180, 1, shift, y, 180, 1);
    // Small glints share the reflected color of the sky at that exact point.
    for (let i = 0; i < 5; i++) {
      const n = y * 5 + i;
      const x = round(hash(n) * 160 + 5 * sin(t * 2 + n));
      const w = 3 + round(hash(n * 7) * 14);
      layer.globalAlpha = fade * (0.5 + 0.36 * sin(t * 4 + n));
      layer.drawImage(source.canvas, x, row, w, 1, x - shift, y, w, 1);
    }
  }
}

// A striped sun behind scrolling ridges. At the peak hour the same vista becomes a city.
function panorama(t: number, ink: string, hour?: number, closing = false) {
  const city = hour !== undefined;
  const night = city && (hour < 6 || hour >= 19);
  const skyColor = night ? "#6252d9" : ink;
  const radius = closing ? 14 : city ? 18 : 32;
  const sx = city ? 90 + sin((hour - 12) * PI / 12) * 36 : 90;
  const sy = (closing ? -6 : city ? -23 : -21) + (1 - ease(t / 1.6)) * 20;
  const light = night ? "#e5e3ff" : "#ffeaac";
  const tint = night ? "#7653cf" : closing ? ink : city ? "#ff9f91" : "#ff3864";
  for (let y = -56; y < 0; y++) {
    rect(skyColor, 0, y, 180, 1, (1 + y / 56) ** 2 * 0.58);
    rect(tint, 0, y, 180, 1, unit(1 + y / 26) * 0.6);
  }
  for (let y = -radius; y < radius; y++) {
    if (!night && y >= -radius / 5 && (y + 10) % 5 < (y > radius / 3 ? 2 : 1)) continue;
    const dx = round(sqrt(radius ** 2 - y ** 2));
    const dy = y + radius * 0.4;
    const end = night && abs(dy) < radius ? Math.min(dx, round(radius * 0.54 - sqrt(radius ** 2 - dy ** 2))) : dx;
    if (end <= -dx) continue;
    rect(light, sx - dx, sy + y, end + dx);
    rect(tint, sx - dx, sy + y, end + dx, 1, ((y + radius) / (radius * 2)) ** 1.5);
  }
  for (let i = 0; i < 26; i++) {
    const x = (hash(i) * 210 + t * (i % 3 + 1)) % 210 - 30;
    rect(i % 3 ? light : ink, x, -6 - hash(i * 3) * 35, 3 + hash(i + 7) * 24, 1, 0.23);
  }
  // Three planes, each with a lit edge facing the sun.
  for (let k = 0; k < 3; k++) {
    const face = k === 2 ? "#080611" : shade(skyColor, k === 0 ? 0.43 : 0.17);
    if (!city) {
      ridge(k, round(t * (1 + k * 2)), face, k === 0 ? tint : k === 1 ? ink : shade(ink, 0.44));
      continue;
    }
    for (let x = 0; x < 180;) {
      const d = abs(x - 90) / 90;
      const w = 3 + round(hash(x + k * 42) * 6);
      const h = Math.max(1, round(7 - k * 4 + d * 7 + 19 * hash(x + 33 * k) * (d + 0.18)));
      rect(face, x, -h, w, h);
      if (h > 17) {
        rect(face, x + 1, -h - 4, 1, 4);
        rect(tint, x + 1, -h - 4, 1, 1, 0.6 + sin(t * 5 + x) * 0.4);
      }
      for (let j = 2; j < h; j += 3)
        for (let i = 1; i < w - 1; i += 2)
          if (hash(x * j + i) > 0.63) rect((x + j) % 3 ? ink : light, x + i, -j, 1, 1, 0.8);
      x += w;
    }
  }
  water(t, closing ? 12 : city ? 26 : 44, closing ? 24 : city ? 46 : 56);
}

// Twenty-seven voxels fall into place in depth order. A band of light travels over the faces.
function tokens(t: number, ink: string) {
  const top = iconInks("", ink)[4], side = shade(ink, 0.48);
  for (let z = 0; z < 3; z++)
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const d = i + j;
        const p = ease((t - (z * 9 + i * 3 + j) / 32) * 2);
        if (p === 0) continue;
        const x = 90 + (i - j) * 10;
        const y = round((d - 2) * 5 + (1 - z) * 10 + sin(PI * t) * 1.5 - (1 - p) * 56);
        const shine = (t * 6 - i - z + 10) % 10 < 1;
        for (let a = -9; a <= 9; a++) {
          const h = Math.floor(abs(a) / 2);
          rect(a === -9 ? side : a === 9 ? "#12121a" : a < 0 ? ink : side, x + a, y + 5 - h, 1, 9);
          rect(shine ? white : top, x + a, y - 4 + h, 1, 9 - h * 2);
        }
      }
}

function coins(t: number, ink: string) {
  const bright = iconInks("", ink)[4], dark = shade(ink, 0.3);
  for (const [x, n] of [[58, 4], [122, 6], [90, 3]]) {
    for (let k = 0; k < n; k++) {
      const p = ease((t - k * 0.125) * 2);
      if (p === 0) continue;
      const y = round(18 - k * 5 - (1 - p) * 70) + (x === 90 ? 5 : 0);
      for (let i = -18; i <= 18; i++) {
        const h = round(5 * sqrt(1 - (i / 18) ** 2));
        rect(dark, x + i, y - h, 1, 2 * h + 5);
        rect(i % 12 < -8 ? white : ink, x + i, y + h, 1, 4, i < 4 ? 1 : 0.5);
        rect(bright, x + i, y - h, 1, h * 2 + 1);
      }
    }
  }
  const cy = round(-9 + sin(t * PI) * 2 - (1 - ease(t)) * 42);
  for (let y = -19; y <= 19; y++) {
    const w = round(sqrt(19.5 ** 2 - y ** 2));
    rect(dark, 90 - w, cy + y + 2, w * 2);
    rect(y < 0 ? bright : ink, 90 - w, cy + y, w * 2);
    if (abs(y) < 16) {
      const r = round(sqrt(16 ** 2 - y ** 2));
      rect(dark, 90 - r, cy + y, r * 2);
      rect(ink, 91 - r, cy + y, r * 2 - 2);
      rect(bright, 90 - r, cy + y, r * 2, 1, unit(1 - abs(y - ((t * 32) % 48 - 24)) / 5));
    }
  }
  for (const y of [-9, -1, 7]) rect(dark, 83, cy + y, 14, 3);
  rect(dark, 83, cy - 7, 3, 6);
  rect(dark, 94, cy, 3, 8);
  rect(dark, 89, cy - 12, 2, 25);
  star(76, cy - 13, white, round(3 + 2 * sin(t * 6)));
}

// A small meadow grows along the same sweep as the activity calendar.
function meadow(t: number, ink: string) {
  const petal = iconInks("", ink)[4], stem = "#76ce75";
  for (let x = 0; x < 180; x++) {
    const y = 18 + round(5 * sin(x / 23));
    rect("#10372d", x, y, 1, 25 - y + hash(x) * 4, ease(t * 2 - x / 175));
  }
  for (let i = 0; i < 145; i++) {
    const x = round(hash(i) * 180);
    const y = 18 + round(5 * sin(x / 23));
    const h = round((3 + hash(i + 8) * 9) * ease(t * 2 - x / 175));
    rect(i % 3 ? "#143c32" : "#205c40", x, y - h, 1, h);
    rect(stem, x + round(sin(i + t * 3)), y - h, 1, 2, h / 20);
  }
  for (const [x, h, size] of [[22, 12, 1], [41, 28, 2], [64, 18, 1], [90, 32, 3], [116, 22, 2], [143, 31, 2], [161, 11, 1]]) {
    const p = ease((t - x / 240) * 2);
    const sway = sin(t * PI + x) * 2;
    const y = round(18 + 5 * sin(x / 23) - h * p);
    for (let j = 0; j < h * p; j++) {
      const xx = x + round(sway * (1 - j / h));
      rect(stem, xx, y + j, 2, 1);
      const leaf = j % 14, dir = j % 28 < 14 ? -1 : 1;
      if (leaf > 6) rect(leaf < 10 ? "#459863" : "#256249", xx + dir * (13 - leaf) - 2, y + j, 5, 2);
    }
    const r = round(size * p);
    if (!r) continue;
    const cx = x + round(sway);
    for (let i = 0; i < 8; i++) {
      const a = i * PI / 4;
      const xx = cx + round(3 * r * cos(a)), yy = y + round(3 * r * sin(a));
      rect(i % 2 ? ink : petal, xx - r, yy - r, 3 * r, 3 * r);
      rect(white, xx - r, yy - r, 2 * r, 1, 0.6);
    }
    rect("#fa964c", cx - r, y - r, r * 3, r * 3);
    rect("#fff493", cx - r, y - r, r * 3, r * 2);
  }
  for (let i = 0; i < 32; i++) {
    const x = (hash(i) * 200 + t * 16) % 200 - 10;
    const y = (hash(i + 8) * 60 + t * 9) % 60 - 34 + sin(i + t * 3) * 3;
    rect(petal, x, y, 2, 1, 0.6);
  }
}

// One ship per row, wearing that agent's colors and entering in time with its logo.
type Fleet = { crew: { color?: string; at: number }[] };
function formation(t: number, { crew }: Fleet, accent: string) {
  crew.forEach(({ color = accent, at }, i) => {
    const rank = Math.ceil(i / 2);
    const dir = i % 2 ? -1 : 1;
    const p = ease((t - at) / 0.56);
    if (!p) return;
    const x = 90 + (crew.length % 2 === 0 ? 14 : 0) + dir * rank * 32;
    const y = round(-14 + 9 * rank + sin(t * 3 + i) * 2 + (1 - p) * 46);
    const side = shade(color, 0.55);
    for (let j = 0; j < 5; j++) {
      const length = (5 - abs(j - 2)) * (2 + hash(Math.floor(t * 15) + j + i));
      rect(color, x + j - 2, y + 6, 1, length, 0.7);
      rect(white, x + j - 2, y + 6, 1, length * 0.35);
      rect(color, x + j - 2, y + 8 + length * 1.4, 1, 2, 0.35);
    }
    for (const d of [-1, 1]) {
      for (let j = 0; j <= 10; j++) {
        const h = j < 3 ? 15 - j * 2 : 11 - j;
        rect(d < 0 ? color : side, x + d * j, y + 5 - h, 1, h);
        rect(white, x + d * j, y + 5 - h, 1, 1, 0.75);
      }
      rect(color, x + d * 9, y - 2, 1, 8);
      rect(white, x + d * 9, y - 2);
    }
    rect(black, x - 1, y - 4, 3, 5);
    rect(white, x, y - 4, 1, 2);
  });
}

function terminal(t: number, ink: string) {
  const dark = shade(ink, 0.42), light = iconInks("", ink)[4];
  const y = round(-26 + (1 - ease(t * 2)) * 30);
  rect(dark, 64, y + 2, 52, 42);
  rect(ink, 61, y + 2, 52, 39);
  rect(light, 63, y, 50, 2);
  rect(dark, 65, y + 4, 44, 30);
  rect("#160f12", 67, y + 6, 42, 27);
  rect(light, 66, y + 36, 3, 2);
  rect(dark, 89, y + 36, 18, 2);
  for (let i = 0; i < 4; i++) {
    rect(light, 74 + i * 2, y + 11 + i * 2, 4, 4);
    rect(ink, 74 + i * 2, y + 23 - i * 2, 4, 4);
  }
  if (t % 1 < 0.65) rect(light, 90, y + 24, 11, 3);
  rect(ink, 58, y + 46, 60, 7);
  rect(dark, 58, y + 53, 60, 2);
  for (let i = 0; i < 11; i++) {
    rect(light, 61 + i * 5, y + 47, 4, 2);
    rect(dark, 61 + i * 5, y + 50, 4, 2, 0.6);
  }
  // Coffee cup and drifting steam.
  rect(ink, 124, y + 37, 15, 15);
  rect(light, 124, y + 36, 15, 2);
  rect(dark, 136, y + 38, 3, 14);
  rect(ink, 139, y + 39, 5, 10);
  rect(black, 139, y + 41, 3, 6);
  for (let i = 0; i < 15; i++) rect(light, 131 + sin(i * 0.5 + t * 5) * 2, y + 32 - i, 2, 1, 0.7 - i / 21);
}

function chat(t: number, ink: string) {
  for (let k = 0; k < 2; k++) {
    const x = k ? 87 : 52;
    const y = round((k ? -6 : -22) + sin(t * PI + k) * 2 + (1 - ease(t * 3 - k)) * 26);
    const color = k ? ink : white;
    rect(black, x - 2, y - 2, 46, 30);
    rect(color, x + 3, y, 36, 26);
    rect(color, x, y + 3, 42, 20);
    for (let i = 0; i < 7; i++) rect(color, x + (k ? 29 + i : 6), y + 26 + i, 7 - i);
    for (let i = 0; i < 3; i++) rect(black, x + 8 + i * 10, y + 11 - 4 * Math.max(0, sin(t * PI * 4 - i * 1.4 - k * 3)), 6, 6);
  }
}

type Subject = "intro" | "tokens" | "cost" | "days" | "craft" | "habits" | "archetype" | "summary" | { hour: number } | Fleet;

export function artwork(c: Ctx, subject: Subject, t: number, accent: string, centerY: number) {
  if (!layer) {
    layer = buffer(160);
    layer.translate(0, horizonY);
  }
  layer.clearRect(0, -horizonY, 180, 160);
  const city = typeof subject === "object" && "hour" in subject;
  const horizon = city || subject === "intro" || subject === "summary";
  sky(t, accent, horizon);
  if (horizon) panorama(t, accent, city ? subject.hour : undefined, subject === "summary");
  else if (subject === "archetype") {
    // A slowly turning halo behind the unlocked icon.
    for (let i = 0; i < 16; i++) {
      const angle = i * PI / 8 + t * 0.24;
      const r = 36 + 3 * sin(i * 3 + t * PI);
      const x = 90 + cos(angle) * r * 1.48;
      const y = sin(angle) * r * 0.8;
      if (i % 4 === 0) star(x, y, accent, 3);
      else rect(accent, x, y, 2, 2, 0.75);
    }
  } else if (subject === "tokens") tokens(t, accent);
  else if (subject === "cost") coins(t, accent);
  else if (subject === "days") meadow(t, accent);
  else if (subject === "craft") terminal(t, accent);
  else if (subject === "habits") chat(t, accent);
  else formation(t, subject, accent);

  // Feather the edges of the stage so the entrances never cross the title or progress bar.
  if (subject !== "intro") {
    const compact = subject === "habits" || (typeof subject === "object" && "crew" in subject);
    const start = subject === "summary" ? 1670 : subject === "archetype" ? 316 : 152;
    const end = subject === "summary" ? 2050 : subject === "archetype" ? 754 : compact ? 564 : 636;
    const fade = layer.createLinearGradient(0, (start - centerY) / 6, 0, (end - centerY) / 6);
    fade.addColorStop(0, "#0000");
    fade.addColorStop(0.13, black);
    fade.addColorStop(0.91, black);
    fade.addColorStop(1, "#0000");
    layer.globalCompositeOperation = "destination-in";
    layer.globalAlpha = 1;
    layer.fillStyle = fade;
    layer.fillRect(0, -horizonY, 180, 160);
    layer.globalCompositeOperation = "source-over";
  }
  c.save();
  c.imageSmoothingEnabled = false;
  c.globalAlpha *= subject === "intro" ? 0.45 + 0.55 * ease(t) : subject === "summary" ? ease(t - 1) : ease(t * 2);
  c.drawImage(layer.canvas, 0, centerY - horizonY * 6, 1080, 160 * 6);
  c.restore();
}
