// What each agent saves on disk, shown as a game inventory: seven pixel items per agent. A full item is read,
// a half-charged one is read only in part, a grey silhouette is something the agent never saves.
// The items charge up row by row when the grid comes into view and each card counts up to its score.
import { rects, rows as I } from "./pixels.ts";

// 9×9 sprites in the same inks as the video's icons: 1 darkest … 3 the color … 5 white; r is red
const ITEMS = [
  { id: "prompts", color: "#ff5cd6", rows: I(`
    .........
    .4433333.
    443333332
    435353532
    333333332
    .3333322.
    ..322....
    ..22.....
    .........`) },
  { id: "tokens", color: "#ffd23f", rows: I(`
    ..22222..
    .2443332.
    244313332
    243313332
    243313332
    243313332
    233313332
    .2333332.
    ..22222..`) },
  { id: "models", color: "#a78bff", rows: I(`
    ..4.4.4..
    .3333333.
    431111134
    .3145413.
    431555134
    .3145413.
    431111134
    .3333333.
    ..4.4.4..`) },
  { id: "tools", color: "#ff6b35", rows: I(`
    .4...3...
    .43.32...
    ..4332...
    ...432...
    ....432..
    .....432.
    ......432
    .......43
    .........`) },
  { id: "lines", color: "#c6f432", rows: I(`
    .........
    .........
    ..3......
    ..3......
    33333.rrr
    ..3......
    ..3......
    .........
    .........`) },
  { id: "projects", color: "#38d9ff", rows: I(`
    .........
    .222.....
    233322222
    244444442
    233333332
    233333332
    233333332
    222222222
    .........`) },
  { id: "time", color: "#2de0b4", rows: I(`
    .........
    ..33333..
    .3555553.
    355515553
    355515553
    355511153
    355555553
    .3555553.
    ..33333..`) },
] as const;
type Item = (typeof ITEMS)[number]["id"];

/** per agent: a note for what it saves only in part, null for what it doesn't save; anything else is read in full */
const READS: Record<string, Partial<Record<Item, string | null>>> = {
  claude: {},
  codex: {},
  antigravity: { projects: null },
  cursor: { tokens: "some chats only", tools: "names, not commands", lines: "AI lines, no deletions", projects: null },
  opencode: {},
  copilot: {},
  grok: {},
  gemini: {},
  amp: {},
  qwen: {},
  cline: { lines: "estimated", projects: null },
  kilo: { projects: "Kilo CLI only" },
};

const FILL = 420; // ms an item takes to charge

const symbol = (it: (typeof ITEMS)[number]) => `<symbol id="it-${it.id}" viewBox="0 0 9 9" shape-rendering="crispEdges">${rects([...it.rows], it.color)}</symbol>`;
const sprite = (id: string, cls: string) => `<svg class="sp ${cls}" aria-hidden="true"><use href="#it-${id}"/></svg>`;

export function startReads() {
  const list = document.querySelector<HTMLElement>(".agents");
  if (!list || list.classList.contains("inv")) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  list.classList.add("inv");
  if (reduce) list.classList.add("play", "still");

  list.insertAdjacentHTML("beforebegin", `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${ITEMS.map(symbol).join("")}</defs></svg>`);
  list.insertAdjacentHTML(
    "beforebegin",
    `<div class="loot-key" aria-hidden="true"><ul>${ITEMS.map((it) => `<li style="--c:${it.color}">${sprite(it.id, "lit")}${it.id}</li>`).join("")}</ul><p><span class="slot is-part" style="--c:#ffd23f"><span class="it">${sprite("tokens", "base")}${sprite("tokens", "lit")}</span></span>partly <span class="slot is-none"><span class="it">${sprite("tokens", "base")}</span></span>not saved</p></div>`,
  );

  const timers: { score: HTMLElement; at: number[]; max: boolean; total: number }[] = [];
  [...list.querySelectorAll<HTMLElement>("li[data-agent]")].forEach((li, card) => {
    const reads = READS[li.dataset.agent!] || {};
    const at: number[] = [];
    let full = 0;
    const slots = ITEMS.map((it, i) => {
      const note = reads[it.id];
      const state = note === undefined ? "full" : note === null ? "none" : "part";
      const d = card * 90 + i * 80;
      if (state !== "none") at.push(d + FILL);
      if (state === "full") full++;
      const tip = state === "full" ? it.id : `${it.id} · ${note ?? "not saved"}`;
      return `<span class="slot is-${state}" tabindex="-1" data-tip="${tip}" style="--c:${it.color};--d:${d}ms;--i:${i}"><span class="it">${sprite(it.id, "base")}${state === "none" ? "" : sprite(it.id, "lit")}</span></span>`;
    }).join("");
    const got = ITEMS.filter((it) => reads[it.id] !== null);
    const part = ITEMS.filter((it) => typeof reads[it.id] === "string").map((it) => `${it.id} (${reads[it.id]})`);
    const none = ITEMS.filter((it) => reads[it.id] === null).map((it) => it.id);
    const said = `: reads ${got.map((it) => it.id).join(", ")}${part.length ? `; only partly ${part.join(", ")}` : ""}${none.length ? `; doesn't save ${none.join(", ")}` : ""}.`;
    const max = full === ITEMS.length;
    li.insertAdjacentHTML("beforeend", `<span class="score${reduce && max ? " max" : ""}" aria-hidden="true">${reduce ? (max ? "MAX" : `${at.length}/7`) : "0/7"}</span><span class="slots">${slots}</span><span class="sr">${said}</span>`);
    timers.push({ score: li.querySelector(".score")!, at, max, total: at.length });
  });
  if (reduce) return;

  const play = () => {
    list.classList.add("play");
    for (const t of timers) {
      t.at.forEach((ms, n) => setTimeout(() => (t.score.textContent = `${n + 1}/7`), ms));
      const end = Math.max(0, ...t.at) + 160;
      setTimeout(() => {
        if (t.max) {
          t.score.textContent = "MAX";
          t.score.classList.add("max");
        }
      }, end);
    }
  };
  const io = new IntersectionObserver(
    (es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      play();
    },
    { threshold: 0.35 },
  );
  io.observe(list);
}
