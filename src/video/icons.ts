// Pixel icons, one per archetype: 16×16 pixel art with shading.
// Each character is one pixel:
//   .  empty
//   1  darkest shade of the archetype color   2  dark shade
//   3  the archetype color                    4  light tint
//   5  white                                  0  black (pupils, holes over a glow)
//   a b c d  extra inks, set per icon in INKS
const I = (s: string) => s.trim().split(/\s+/);

export const ICONS: Record<string, string[]> = {
  whale: I(`
    ...4..5..4......
    ....4.4.4.......
    .....444........
    ......4......3.3
    ......4......333
    ...23333332...3.
    .23333333333323.
    233333333333333.
    3305333333333332
    3333333333333322
    344333333333332.
    .44444433333332.
    ..44444444222...
    ...444444.......
    ................
    ................`),
  polite: I(`
    ..............5.
    .............555
    ..............5.
    ..3333....3333..
    .344333..333332.
    3455333333333332
    3443333333333332
    3433333333333322
    .33333333333322.
    ..333333333322..
    ...3333333322...
    ....33333322....
    .....333322.....
    ......3322......
    .......22.......
    ................`),
  owl: I(`
    ..3..........3..
    ..33........33..
    ..333333333333..
    .334aa4444aa433.
    .33a50a44a50a33.
    .33a00abba00a33.
    .334aa4bb4aa433.
    ..333444444333..
    .33344244244333.
    .23344444444332.
    .23342442442332.
    ..233444444332..
    ...2233333322...
    .....bb..bb.....
    cccccccccccccccc
    .dd.......dd....`),
  bird: I(`
    .......3........
    ......33........
    .....44333......
    ...443333333....
    ..44333333333...
    .4333333333333..
    .4333333303333..
    .433333333b33aa.
    .433333333333ab.
    .4322223333332b.
    .4322222333332.b
    ..32223333332..b
    ...333333322..b.
    .....22222......
    .....aa.aa......
    ................`),
  streak: I(`
    .......3........
    ......33........
    ......333.......
    .....3333...3...
    .....33333..33..
    ....3333333.33..
    ...33333a333333.
    ...3333aa333333.
    ..3333aaa33a333.
    ..333aaaaaaa333.
    .333aabbbbaaa333
    .33aabbbbbbaa33.
    .33aabb55bbaa33.
    ..3aab5555baa3..
    ...3aab55baa3...
    ....33aaaa33....`),
  marathon: I(`
    2222222222222222
    .2.4111111111.2.
    .2.4111111111.2.
    .2..33333333..2.
    .2...333333...2.
    .2....3333....2.
    .2.....33.....2.
    .2....1331....2.
    .2...113311...2.
    .2..11133111..2.
    .2.4111331111.2.
    .2.4113333111.2.
    .2.4333333331.2.
    .2.3333333333.2.
    .2............2.
    2222222222222222`),
  poly: I(`
    ................
    ......222222222.
    .....22222222222
    .....22444444222
    .....22444222222
    .....22222222222
    .333333333.2222.
    33333333333..22.
    33333333333...2.
    33553553553.....
    33553553553.....
    33333333332.....
    .333333322......
    ..33............
    ..3.............
    ................`),
  weekend: I(`
    ...55......55...
    .33553333335533.
    .33553333335533.
    .33333333333333.
    .31111111111113.
    .31212121214143.
    .31111111111113.
    .31212121214143.
    .31111111111113.
    .31212121214143.
    .31111111111113.
    .31212121255553.
    .31111111155553.
    .33333333333333.
    ..222222222222..
    ................`),
  boss: I(`
    ................
    ...........5335.
    ......355335335.
    .4335535533.....
    .43355..........
    .43355335533553.
    .43355335533553.
    .22222222222222.
    .21111111111112.
    .21444444111112.
    .21111111111112.
    .21444444444112.
    .21111111111112.
    .21444411444112.
    .22222222222222.
    ................`),
  delegator: I(`
    .......55.......
    .......44.......
    .......33.......
    ...3333333333...
    ...3111111113...
    ..231551155132..
    ..231551155132..
    ..231111111132..
    ...3114444113...
    ...3333333333...
    .....222222.....
    .a.4444334444.a.
    .aa4433333344aa.
    ..a.44333344.a..
    ....22....22....
    ...222....222...`),
  spicy: I(`
    .....33333......
    ...3344443333...
    .33444333333333.
    3300333333330033
    3333003333003333
    3335503333055333
    3333333333333332
    3333305555033332
    .33333000033332.
    ..222222222222..
    .......a55......
    ......a5555a....
    ........55a.....
    .......55a......
    ......5a........
    .....a..........`),
  vibe: I(`
    ......5.........
    ......5......b..
    .....555....bbb.
    .....553.....b..
    ....55533.......
    ...5555333......
    .5555555333.....
    5555555553332...
    .3335553332.....
    ...333332.......
    ....3332.....c..
    .....332....ccc.
    .a...32......c..
    aaa...2.........
    .a....2.........
    ................`),
};

// extra inks per icon (fixed colors that do not follow the archetype color)
const INKS: Record<string, Record<string, string>> = {
  owl: { a: "#ffd23f", b: "#ff9f2e", c: "#8a5a2b", d: "#4a2f17" },
  bird: { a: "#ff9f2e", b: "#ff6fae" },
  streak: { a: "#ff9f2e", b: "#ffd23f" },
  delegator: { a: "#ffd23f" },
  spicy: { a: "#ffd23f" },
  vibe: { a: "#c6f432", b: "#38d9ff", c: "#ff5cd6" },
};

const rgb = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hex = (c: number[]) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const toward = (h: string, to: number[], t: number) => hex(rgb(h).map((v, i) => v + (to[i] - v) * t));

/** the color of every ink of an icon, drawn in `accent` */
export function iconInks(id: string, accent: string): Record<string, string> {
  return {
    "0": "#000000",
    "1": toward(accent, [0, 0, 0], 0.7),
    "2": toward(accent, [0, 0, 0], 0.42),
    "3": accent,
    "4": toward(accent, [255, 255, 255], 0.5),
    "5": "#ffffff",
    ...INKS[id],
  };
}

export interface IconPixel {
  x: number;
  y: number;
  color: string;
}
// One saturated accent per scene on pure black; each archetype has its own color to match its icon.
export const ACCENTS = ["#ff6b35", "#c6f432", "#38d9ff", "#ff5cd6", "#a78bff", "#ffd23f"];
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

const pixelCache = new Map<string, { w: number; h: number; px: IconPixel[] }>();
/** the lit pixels of an icon, row by row */
export function iconPixels(id: string, accent: string): { w: number; h: number; px: IconPixel[] } {
  const key = id + "|" + accent;
  let hit = pixelCache.get(key);
  if (hit) return hit;
  const rows = ICONS[id] || ICONS.vibe;
  const inks = iconInks(ICONS[id] ? id : "vibe", accent);
  const px: IconPixel[] = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => inks[ch] && px.push({ x, y, color: inks[ch] })));
  hit = { w: Math.max(...rows.map((r) => r.length)), h: rows.length, px };
  pixelCache.set(key, hit);
  return hit;
}
