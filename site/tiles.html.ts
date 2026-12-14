// Markup of the hero's floating logos, generated at build time so they paint with the page.
// Each logo stands on a pixel-art planet (drawn by tiles.ts); darker copies of the logo stacked in depth
// give it its 3D extrusion.
import { COLOR_LOGOS } from "./logos.gen.ts";

// [logo, tint for monochrome marks, x %, y %, planet size px, depth for parallax, planet kind]
export const TILES: [string, string, number, number, number, number, string][] = [
  ["claudecode", "", 9, 30, 132, 1, "violet"],
  ["opencode", "#ffffff", 27, 8, 90, 0.6, "rose"],
  ["antigravity", "", 73, 8, 90, 0.6, "amber"],
  ["codex", "", 91, 30, 132, 1, "lime"],
  ["cursor", "#ffffff", 18, 76, 102, 0.8, "teal"],
  ["githubcopilot", "#ffffff", 82, 76, 102, 0.8, "ember"],
];

const EXTRUDE = 7;
// the planets double as an easter egg (bugs.ts): each one launches its agent
const NAMES: Record<string, string> = { claudecode: "Claude Code", opencode: "OpenCode", antigravity: "Antigravity", codex: "Codex", cursor: "Grok Build", githubcopilot: "Copilot" };

export function tilesHTML() {
  // one <symbol> per logo; the extrusion copies are just <use> references
  const symbols = TILES.map(([key]) => {
    const svg = COLOR_LOGOS[key] || "";
    const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1] || "0 0 24 24";
    const [, , vw, vh] = viewBox.split(/[\s,]+/).map(Number);
    // A userSpaceOnUse mask/filter with no size defaults to 120% of its viewport, and the viewport of
    // a <symbol> in the 0×0 defs <svg> is empty, so it clips the whole logo (Antigravity's colour
    // mark). Pin the region to what it is in the logo's own viewBox.
    const inner = svg
      .replace(/^[\s\S]*?<svg[^>]*>/, "")
      .replace(/<\/svg>\s*$/, "")
      .replace(/<(mask|filter)\b([^>]*)>/g, (tag, name, attrs) =>
        /Units="userSpaceOnUse"/.test(attrs) && !/\swidth=/.test(attrs) ? `<${name}${attrs} width="${+(vw * 1.2).toFixed(3)}" height="${+(vh * 1.2).toFixed(3)}">` : tag,
      );
    return `<symbol id="lg-${key}" viewBox="${viewBox}">${inner}</symbol>`;
  }).join("");
  const use = (key: string) => `<svg><use href="#lg-${key}"/></svg>`;
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${symbols}</defs></svg><div class="tiles" aria-hidden="true">${TILES.map(([key, tint, x, y, size, depth, kind]) => {
    const glyphs = Array.from({ length: EXTRUDE }, (_, i) => `<span class="glyph" style="--k:${i + 1}">${use(key)}</span>`).join("");
    return `<div class="tile" data-agent="${key}" data-name="${NAMES[key] || key}" data-depth="${depth}" data-planet="${kind}" style="--x:${x}%;--y:${y}%;--s:${size}px${tint ? `;color:${tint}` : ""}"><canvas class="planet"></canvas><div class="logo-3d">${glyphs}<span class="glyph top">${use(key)}</span></div></div>`;
  }).join("")}</div>`;
}
