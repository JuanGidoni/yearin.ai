// Small pixel art for the landing, drawn in the video icons' inks: 1 darkest … 3 the color … 5 white, r red.
// Also paints the "how it works" step icons, which assemble pixel by pixel when the steps come into view.
import { iconInks } from "../src/video/icons.ts";

export const rows = (s: string) => s.trim().split(/\s+/);
const inksOf = (color: string): Record<string, string> => ({ ...iconInks("", color), r: "#ff4d6d" });

/** rects of a sprite; runs of one ink merge into one rect unless every pixel needs its own (to animate it) */
export function rects(art: string[], color: string, each = false, delay?: (x: number, y: number) => number) {
  const inks = inksOf(color);
  let out = "";
  art.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const ch = row[x];
      let n = 1;
      if (!each) while (row[x + n] === ch) n++;
      if (inks[ch]) out += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${inks[ch]}"${delay ? ` style="--d:${delay(x, y)}ms"` : ""}/>`;
      x += n;
    }
  });
  return out;
}

const STEPS: Record<string, { color: string; art: string[] }> = {
  // a terminal with a prompt
  run: {
    color: "#c6f432",
    art: rows(`
      ................
      .33333333333333.
      .35353533333333.
      .33333333333333.
      .31111111111113.
      .31111111111113.
      .31411111111113.
      .31141111111113.
      .31114111111113.
      .31141111111113.
      .31411155551113.
      .31111111111113.
      .31111111111113.
      .33333333333333.
      ................
      ................`),
  },
  // a magnifier reading lines of logs
  read: {
    color: "#38d9ff",
    art: rows(`
      ................
      ....33333.......
      ...3111113......
      ..311111113.....
      ..315544113.....
      ..311111113.....
      ..314444413.....
      ...3111113......
      ....3333322.....
      ..........222...
      ...........222..
      ............222.
      .............22.
      ................
      ................
      ................`),
  },
  // a phone playing your vertical video, with a sparkle
  share: {
    color: "#ff5cd6",
    art: rows(`
      ................
      ....33333333....
      ....33311333..4.
      ....31111113.444
      ....31111113..4.
      ....31511113....
      ....31551113....
      ....31555113....
      ....31555113....
      ....31551113....
      ....31511113....
      ....31111113....
      ....33333333....
      ....33344333....
      ....33333333....
      ................`),
  },
};

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function startSteps() {
  const root = document.querySelector<HTMLElement>(".steps");
  if (!root) return;
  root.querySelectorAll<HTMLElement>(".step-ic[data-ic]").forEach((el, i) => {
    const icon = STEPS[el.dataset.ic!];
    if (!icon || el.firstChild) return;
    // top rows first, a little shuffled, each step after the previous one
    const delay = (x: number, y: number) => Math.round(i * 260 + (hash(y * 31 + x + i * 7) * 0.5 + (y / 16) * 0.5) * 520);
    el.innerHTML = `<svg viewBox="0 0 16 16" shape-rendering="crispEdges">${rects(icon.art, icon.color, true, delay)}</svg>`;
  });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return root.classList.add("drawn");
  const io = new IntersectionObserver(
    (es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      root.classList.add("drawn", "assemble");
    },
    { threshold: 0.4 },
  );
  io.observe(root);
}
