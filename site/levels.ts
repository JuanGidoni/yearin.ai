// "Which one are you?" as a character select: the roster lists the twelve titles and the one picked takes the
// stage, its pixel icon assembling over a dithered spotlight in its color (the same art as the video).
// It cycles on its own while on screen, pauses under the pointer and stops for good once you pick one.
import { archetypeAccent, iconPixels } from "../src/video/icons.ts";

const S = 4; // css px per pixel of the spotlight
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);
// brightness of the spotlight's steps, as a share of the title's color
const GLOW = [0, 0.06, 0.11, 0.17, 0.26];
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const rgb = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** the icon as crisp SVG; with `assemble`, each pixel gets a delay so they pop in from the top like in the video */
function iconSVG(id: string, color: string, assemble = false) {
  const { w, h, px } = iconPixels(id, color);
  const rects = px
    .map((d) => {
      const delay = assemble ? ` style="--d:${Math.round((hash(d.y * 31 + d.x) * 0.6 + (d.y / h) * 0.4) * 420)}ms"` : "";
      return `<rect x="${d.x}" y="${d.y}" width="1" height="1" fill="${d.color}"${delay}/>`;
    })
    .join("");
  return `<svg viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges"${assemble ? ' class="in"' : ""}>${rects}</svg>`;
}

export function startLevels() {
  const root = document.querySelector<HTMLElement>(".select");
  if (!root) return;
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const stage = $<HTMLElement>(".stage");
  const cv = $<HTMLCanvasElement>(".stage-glow");
  const icon = $<HTMLElement>(".stage-icon");
  const burst = $<HTMLElement>(".stage-burst");
  const name = $<HTMLElement>(".stage-name");
  const req = $<HTMLElement>(".stage-req");
  const timer = $<HTMLElement>(".stage-timer");
  const list = $<HTMLElement>(".lv");
  const buttons = [...root.querySelectorAll<HTMLButtonElement>(".lv button[data-level]")];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  for (const b of buttons) {
    const id = b.dataset.level!;
    const c = archetypeAccent(id);
    b.style.setProperty("--c", c);
    b.querySelector(".ic")!.innerHTML = iconSVG(id, c);
  }

  // spotlight: precompute the dithered intensity grid on resize; color switches are a fast palette lookup
  let color = "#ffffff";
  const ctx = cv.getContext("2d")!;
  let img: ImageData | null = null;
  let px: Uint32Array | null = null;
  let grid: Uint8Array | null = null;
  const lut = new Uint32Array(5);
  const paint = () => {
    if (!img || !px || !grid) {
      layout(false);
      if (!img || !px || !grid) return;
    }
    const [R, G, B] = rgb(color);
    for (let i = 0; i < 5; i++) {
      const k = GLOW[i];
      lut[i] = (0xff000000 | (((B * k) | 0) << 16) | (((G * k) | 0) << 8) | ((R * k) | 0)) >>> 0;
    }
    for (let i = 0, len = grid.length; i < len; i++) px[i] = lut[grid[i]];
    ctx.putImageData(img, 0, 0);
  };
  const layout = (repaint = true) => {
    const r = stage.getBoundingClientRect(), ir = icon.getBoundingClientRect();
    if (!r.width || !ir.width) return;
    const w = Math.ceil(r.width / S), h = Math.ceil(r.height / S);
    cv.width = w;
    cv.height = h;
    img = ctx.createImageData(w, h);
    px = new Uint32Array(img.data.buffer);
    grid = new Uint8Array(w * h);
    const cx = (ir.left + ir.width / 2 - r.left) / S, cy = (ir.top + ir.height * 0.46 - r.top) / S;
    const rad = (ir.width / S) * 1.05;
    const fy = (ir.bottom - r.top) / S + 2, frx = (ir.width / S) * 0.46, fry = Math.max(3, ir.width / S / 14);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - cx, (y - cy) * 1.15) / rad;
        let v = Math.max(0, 1 - d) ** 1.3 * 3.4;
        const e = ((x - cx) / frx) ** 2 + ((y - fy) / fry) ** 2;
        if (e < 1.6) v = Math.max(v, 4.4 - e * 2.2);
        grid[y * w + x] = Math.max(0, Math.min(4, Math.floor(v + BAYER[(y & 3) * 4 + (x & 3)] - 0.25)));
      }
    if (repaint) paint();
  };
  new ResizeObserver(() => layout(true)).observe(stage);

  // a ring of pixels flying out: only when you pick one yourself (removed when done, see the px-in note in site.css)
  burst.addEventListener("animationend", (e) => (e.target as Element).remove());
  const pop = () => {
    if (reduce) return;
    burst.innerHTML = Array.from({ length: 16 }, (_, k) => {
      const a = (k / 16) * Math.PI * 2 + Math.random() * 0.35;
      const dist = 130 + Math.random() * 90;
      const snap = (v: number) => Math.round(v / 4) * 4;
      return `<i style="--dx:${snap(Math.cos(a) * dist)}px;--dy:${snap(Math.sin(a) * dist * 0.8)}px"></i>`;
    }).join("");
  };

  let cur = -1;
  const pick = (i: number, how: "auto" | "hover" | "pick" | "first") => {
    if (i === cur) return;
    cur = i;
    const b = buttons[i];
    const id = b.dataset.level!;
    color = archetypeAccent(id);
    buttons.forEach((x, k) => x.setAttribute("aria-pressed", String(k === i)));
    root.style.setProperty("--c", color);
    icon.innerHTML = iconSVG(id, color, how !== "first" && !reduce);
    name.textContent = b.querySelector("b")!.textContent;
    req.textContent = b.querySelector(".req")!.textContent;
    paint();
    if (how === "pick") pop();
    restart();
  };

  // autoplay: the timer bar under the stage runs out, the next title steps in
  let auto = !reduce, hovering = false, visible = false;
  const restart = () => {
    timer.classList.remove("run");
    void timer.offsetWidth;
    if (auto) timer.classList.add("run");
  };
  const sync = () => root.classList.toggle("paused", hovering || !visible);
  const stop = () => {
    auto = false;
    root.classList.remove("auto");
    timer.classList.remove("run");
  };
  if (auto) root.classList.add("auto");
  timer.addEventListener("animationend", () => auto && pick((cur + 1) % buttons.length, "auto"));
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    sync();
  }, { threshold: 0.35 }).observe(root);
  root.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse") return;
    hovering = true;
    sync();
  });
  root.addEventListener("pointerleave", () => {
    if (!hovering) return;
    hovering = false;
    sync();
    restart(); // a full turn for the one you left on
  });

  buttons.forEach((b, i) => {
    b.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && pick(i, "hover"));
    b.addEventListener("click", () => {
      stop();
      if (cur === i) pop();
      else pick(i, "pick");
    });
    b.addEventListener("focus", () => {
      if (b.matches(":focus-visible")) {
        stop();
        pick(i, "pick");
      }
    });
  });
  // arrows move through the roster like a game menu
  list.addEventListener("keydown", (e) => {
    const cols = getComputedStyle(list).gridTemplateColumns.split(" ").length;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    let i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    if (step) i = (i + step + buttons.length) % buttons.length;
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = buttons.length - 1;
    else return;
    e.preventDefault();
    buttons[i].focus();
  });

  pick(0, "first");
}
