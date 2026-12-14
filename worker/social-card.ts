import { best, METRICS, percentile } from "../src/shared/rankings.ts";
// Indexed PNG with a tiny Geist Pixel atlas. No browser, font fetch or user-supplied image.
import glyphs from "./card-font.json";
import { archetypeAccent, iconPixels } from "../src/video/icons.ts";
import { buildHeatmap } from "../src/shared/heatmap.ts";
import { compact } from "../src/shared/format.ts";
import type { Stats } from "../src/shared/types.ts";

const W = 1200, H = 630;
const atlas: Record<string, number[]> = glyphs;

// PNG chunks store the size, four-byte name, data and CRC32 (name + data).
function chunk(type: string, data = new Uint8Array()) {
  const block = new Uint8Array(data.length + 12);
  const view = new DataView(block.buffer);
  view.setUint32(0, data.length);
  block.set(new TextEncoder().encode(type), 4);
  block.set(data, 8);
  let crc = -1;
  for (let i = 4; i < block.length - 4; i++) {
    crc ^= block[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  view.setUint32(block.length - 4, ~crc);
  return block;
}

export async function socialCard(s: Stats) {
  const pixels = new Uint8Array((W + 1) * H); // first byte of every row = filter 0
  const colors: number[] = [0x05050a];
  const color = (rgb: number) => colors.includes(rgb) ? colors.indexOf(rgb) : colors.push(rgb) - 1;
  const rect = (x: number, y: number, w: number, h: number, ink: number) => {
    const left = Math.max(0, Math.round(x)), right = Math.min(W, Math.round(x + w));
    for (let j = Math.max(0, Math.round(y)); j < Math.min(H, Math.round(y + h)); j++) {
      const row = j * (W + 1) + 1;
      pixels.fill(ink, row + left, row + right);
    }
  };
  const text = (value: string, x: number, y: number, size: number, ink: number, max = W) => {
    const chars = Array.from(value, ch => atlas[ch] || atlas[" "]);
    size = Math.min(size, max / chars.reduce((n, c) => n + c[0], 0));
    for (const [width, ...rows] of chars) {
      rows.forEach((bits, j) => {
        for (let i = 0; i < width; i++) if (bits & (1 << i)) rect(x + i * size, y + j * size, size, size, ink);
      });
      x += width * size;
    }
  };
  const { id, title } = s.archetype;
  const hex = archetypeAccent(id);
  const rgb = parseInt(hex.slice(1), 16);
  const tint = (v: number) => color([16, 8, 0].reduce((n, shift) => n | Math.round(((rgb >> shift) & 255) * v) << shift, 0));
  const white = color(0xffffff), gray = color(0xbabac6), accent = color(rgb);
  const cx = 935, cy = 226;
  // Concentric, stepped halos and stars behind the same 16x16 sprite as the film.
  for (let y = 0; y < 420; y += 8) for (let x = 0; x < W; x += 8) {
    const d = Math.hypot(x - cx, y - cy);
    if (d < 188) rect(x, y, 8, 8, tint(0.08 + Math.floor((188 - d) / 30) * 0.045));
    if (d > 180 && x % 32 === 0 && y % 32 === 0) rect(x, y, 2, 2, color(0x272731));
  }
  for (const [x, y, k] of [[748, 102, 6], [1095, 58, 4], [1130, 291, 7], [728, 338, 3], [795, 367, 4], [1127, 152, 3]]) {
    for (let i = -3; i <= 3; i++) {
      const r = i === 0 ? 3 : Math.abs(i) === 1 ? 1 : 0;
      rect(x - r*k, y + i*k, (r*2 + 1)*k, k, i === 0 ? white : accent);
    }
  }
  const icon = iconPixels(id, hex);
  for (const p of icon.px) rect(cx + (p.x - icon.w/2)*15, cy + (p.y - icon.h/2)*15, 15, 15, color(parseInt(p.color.slice(1), 16)));
  text("yearin.ai", 59, 49, 1.65, white);
  const rank = best(s.global)[0];
  if (rank) text(`${percentile(rank)} - ${METRICS[rank.metric][0]}`, 285, 53, 1.24, accent, 434);
  text(`My ${s.year} in AI.`, 60, 127, 2.1, white);
  text(title, 55, 199, 3.8, accent, 657);
  const t = s.totals;
  const metrics = [["Tokens", compact(t.tokens)], ["Prompts", compact(t.prompts)], ["Active days", String(t.activeDays)]];
  metrics.forEach(([label, value], i) => {
    text(value, 58 + i*223, 319, 2.35, white, 198);
    text(label, 60 + i*223, 384, 1.12, gray);
  });
  const ramp = [color(0x1e1e28), tint(0.36), tint(0.57), tint(0.8), accent];
  const { cells } = buildHeatmap(s);
  for (const cell of cells) rect(62 + cell.col*20, 455 + cell.row*18, 16, 14, ramp[cell.level]);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, W);
  view.setUint32(4, H);
  header.set([8, 3], 8);
  const palette = new Uint8Array(colors.flatMap(n => [n >> 16, n >> 8, n]));
  const stream = new Response(pixels).body!.pipeThrough(new CompressionStream("deflate"));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]), chunk("IHDR", header), chunk("PLTE", palette), chunk("IDAT", compressed), chunk("IEND")]);
}
