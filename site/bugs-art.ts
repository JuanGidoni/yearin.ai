// Pixel art for the bug-squashing easter egg (bugs.ts): the swarm, the tests, power-ups, odd visitors and
// the three CEO bosses. Bitmaps are rows of characters; one-color ones use "#", the rest a palette where "."
// (or any letter missing from it) is transparent. Rows narrower than the sprite are centered.

export interface Sprite {
  w: number;
  h: number;
  px: Uint32Array; // ABGR, 0 = transparent
}

export const abgr = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255)) >>> 0;
};
export const flip = (rows: string[]) => [...rows].reverse();

export function sprite(rows: string[], color: string | number): Sprite {
  return paint(rows, { "#": color });
}
export type Pal = Record<string, string | number | ((x: number, y: number) => string)>;
export function paint(rows: string[], pal: Pal): Sprite {
  const w = Math.max(...rows.map((r) => r.length)), h = rows.length;
  const px = new Uint32Array(w * h);
  rows.forEach((row, y) => {
    const off = (w - row.length) >> 1;
    for (let x = 0; x < row.length; x++) {
      const v = pal[row[x]];
      if (v === undefined) continue;
      px[y * w + off + x] = typeof v === "number" ? v : abgr(typeof v === "function" ? v(off + x, y) : v);
    }
  });
  return { w, h, px };
}
/** The same sprite, every pixel one color (hit flashes, ghosts). */
export function silhouette(sp: Sprite, color: number): Sprite {
  return { w: sp.w, h: sp.h, px: sp.px.map((c) => (c ? color : 0)) };
}

// ── the swarm (drawn head up, flipped so they face the ship) ──────────────────────────
export const FLY = [
  ["....###....", "##.##.##.##", "###.###.###", ".##.###.##.", "....###....", "....#.#....", "....###....", ".....#....."],
  ["....###....", "...##.##...", "....###....", ".##.###.##.", "###.###.###", "##..#.#..##", "....###....", ".....#....."],
];
export const BEETLE = [
  ["...#...#...", "....###....", ".#.#####.#.", "..#######..", "#.###.###.#", ".####.####.", "..###.###..", ".#.##.##.#.", "....#.#...."],
  ["..#.....#..", "....###....", "#..#####..#", ".#########.", "..###.###..", "#####.#####", "..###.###..", "#..##.##..#", "....#.#...."],
];
export const LADYBUG = [
  ["...#...#...", "....###....", "...##.##...", "#.###.###.#", ".#.##.##.#.", ".####.####.", "###.#.#.###", "..###.###..", "...##.##..."],
  ["...#...#...", "....###....", "#..##.##..#", ".####.####.", "##.##.##.##", ".####.####.", ".##.#.#.##.", "#.###.###.#", "...##.##..."],
];
/** kinds of bug, top row to bottom: frames, color, points */
export const KINDS: [string[][], string, number][] = [
  [FLY, "#ff5cd6", 30],
  [BEETLE, "#a78bff", 20],
  [BEETLE, "#38d9ff", 20],
  [LADYBUG, "#ffd23f", 10],
  [LADYBUG, "#ff6b35", 10],
];

// tests keep the bugs out: little terminal windows with a prompt carved in
export const SHIELD = [
  "..################..",
  ".##################.",
  "##.#.#.#############",
  "####################",
  "###.################",
  "####.###############",
  "#####.##############",
  "####.###############",
  "###.####.....#######",
  "####################",
  "######........######",
];
export const SHIP = ["......#......", ".....###.....", ".....###.....", "....#####....", "...#######...", "..#########..", ".###########.", "#############", "###..###..###"];
export const COMET = ["..#..", ".###.", "#####", ".###.", "..#.."];
export const HEART = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."];
export const DIGITS: Record<string, string[]> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"], "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"], "3": ["###", "..#", ".##", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"], "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"], "7": ["###", "..#", "..#", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"], "9": ["###", "#.#", "###", "..#", "###"],
  "+": ["...", ".#.", "###", ".#.", "..."], x: ["...", "#.#", ".#.", "#.#", "..."],
};

// odd visitors
export const DUCK = paint(
  ["..yyy....", ".yyyyy...", ".yyeyyoo.", ".yyyyyoo.", "..yyy....", "yyyyyyyy.", "yyYyyyyyy", "yyYYyyyyy", ".yyyyyyy.", "..yyyyy.."],
  { y: "#ffd23f", Y: "#f0a81c", o: "#ff6b35", e: "#111111" },
);
export const ROCKET = paint(["r.r", "rwr", "www", "www", "wbw", "www", ".r."], { r: "#ff4f5e", w: "#f2f2f2", b: "#38d9ff" });

// ── loot: XP tokens, and capsules that sometimes drop ───────────────────────────────
export const GEM = [".#.", "###", ".#."];
export const BIG_GEM = ["..#..", ".###.", "#####", ".###.", "..#.."];
export type DropId = "life" | "reset" | "chest";
export const DROPS: Record<DropId, { glyph: string[]; color: string; name: string; note: string }> = {
  life: { glyph: [".#.#.", "#####", "#####", ".###.", "..#.."], color: "#ff6fae", name: "git revert", note: "+1 life" },
  reset: { glyph: ["..#..", "..#..", "..#..", ".....", "..#.."], color: "#ffffff", name: "git reset --hard", note: "wipes the screen" },
  chest: { glyph: ["#####", "#.#.#", "#####", "#...#", "#####"], color: "#ffd23f", name: "Lucky commit", note: "free upgrade" },
};
export function capsule(glyph: string[], color: string): Sprite {
  return paint([".#####.", ...glyph.map((r) => "#" + r.replace(/#/g, "g") + "#"), ".#####."], { "#": color, g: "#ffffff" });
}

// ── upgrades: weapons that fire on their own, and passives ──────────────────────────
export type UpId = "main" | "linter" | "auto" | "grep" | "fork" | "reload" | "prompt" | "ci" | "context" | "coffee" | "ram" | "types";
export interface UpDef {
  name: string;
  kind: "weapon" | "passive";
  max: number;
  color: string;
  icon: string[]; // 7×7
  /** what the next level does */
  next: (lv: number) => string;
}
export const UPS: Record<UpId, UpDef> = {
  main: {
    name: "Main thread", kind: "weapon", max: 6, color: "#ffffff",
    icon: ["...#...", "...#...", "..###..", "..###..", ".#####.", "...#...", "..#.#.."],
    next: (l) => ["Fires straight up", "+40% damage", "Two shots", "Fires faster", "Three shots, spread", "Shots pierce a bug"][l] || "",
  },
  linter: {
    name: "Linter", kind: "weapon", max: 5, color: "#c6f432",
    icon: ["..#....", ".....#.", "#..#...", "..###..", "...#..#", ".#.....", "....#.."],
    next: (l) => (l ? "+1 orbiting linter, faster" : "Orbits the ship, eats bolts and bugs"),
  },
  auto: {
    name: "Autocomplete", kind: "weapon", max: 5, color: "#38d9ff",
    icon: ["...#...", "..###..", "..###..", "..###..", ".#####.", ".#.#.#.", "...#..."],
    next: (l) => (l ? "+1 missile, shorter cooldown" : "Homing missiles"),
  },
  grep: {
    name: "grep", kind: "weapon", max: 5, color: "#ff5cd6",
    icon: ["..###..", "..###..", "..###..", "..###..", "..###..", ".#####.", "#######"],
    next: (l) => (l ? "Wider, more often" : "A beam that burns a whole column"),
  },
  fork: {
    name: "Fork bomb", kind: "weapon", max: 5, color: "#ff6b35",
    icon: ["#..#..#", ".#.#.#.", "..###..", "###.###", "..###..", ".#.#.#.", "#..#..#"],
    next: (l) => (l ? "+2 shards, more often" : "Bursts into shards"),
  },
  reload: {
    name: "Hot reload", kind: "weapon", max: 5, color: "#ffd23f",
    icon: ["....##.", "...##..", "..##...", ".#####.", "...##..", "..##...", ".##...."],
    next: (l) => (l ? "Chains to +1 bug, more often" : "Lightning that chains between bugs"),
  },
  prompt: {
    name: "Prompt engineering", kind: "passive", max: 5, color: "#a78bff",
    icon: [".......", "#......", ".#.....", "..#....", ".#.....", "#..###.", "......."],
    next: () => "+20% damage",
  },
  ci: {
    name: "Faster CI", kind: "passive", max: 5, color: "#38d9ff",
    icon: ["..###..", ".#...#.", "#..#..#", "#..##.#", "#.....#", ".#...#.", "..###.."],
    next: () => "-10% weapon cooldowns",
  },
  context: {
    name: "Bigger context window", kind: "passive", max: 4, color: "#c6f432",
    icon: ["##...##", "#.....#", ".......", "...#...", ".......", "#.....#", "##...##"],
    next: () => "Grab tokens from further away",
  },
  coffee: {
    name: "Coffee", kind: "passive", max: 4, color: "#ff6b35",
    icon: [".#.#...", "#.#....", ".......", "#####..", "#####.#", "#####.#", ".###..."],
    next: () => "+12% move speed, shorter dash cooldown",
  },
  ram: {
    name: "More RAM", kind: "passive", max: 3, color: "#ff6fae",
    icon: [".#.#.#.", "#######", "#.....#", "#.###.#", "#.....#", "#######", ".#.#.#."],
    next: () => "+1 max life, heals",
  },
  types: {
    name: "Type safety", kind: "passive", max: 4, color: "#ffffff",
    icon: ["#######", "#.....#", "#.###.#", "#..#..#", "#..#..#", "#.....#", "#######"],
    next: (l) => (l ? "Recharges faster" : "A shield that blocks a hit, recharges"),
  },
};

// ── the bosses: three CEOs, as pixel caricatures ─────────────────────────────────────
export type BossId = "elon" | "sam" | "dario";
export interface BossDef {
  id: BossId;
  name: string;
  face: string[];
  pal: Pal;
  intro: string;
  lines: string[];
  defeat: string;
  /** a line for a particular pilot */
  vs?: Record<string, string>;
}
/** a symmetric row from its left half */
const m = (half: string) => half + [...half].reverse().join("");
const SKIN = { s: "#efc19f", S: "#cf9877", k: "#140d0b", w: "#ffffff", e: "#1b1b1b", t: "#ffffff", m: "#6a1f24", r: "#c0605a" };
// tight curls: three tones in a scattered pattern
const curls = (x: number, y: number) => ((x + (y % 2) * 2) % 4 === 0 ? "#5a3e30" : (x * 2 + y * 3) % 7 === 0 ? "#170f0c" : "#2e1f18");

export const BOSSES: BossDef[] = [
  {
    id: "elon",
    name: "Elon Husk",
    pal: { ...SKIN, h: "#4a3426", d: "#2c1e16", H: "#6e5039", b: "#3a281d", c: "#2f2f33", C: "#45454b" },
    face: [
      m("kkkk"), m("kkddhh"), "kdhhhHHHhhhhdk", "kdhhHHHhhhhhhhdk", m("kdhhhhhhh"), m("kdhhhhhhhh"),
      m("kdhhsssssss"), m("khsssssssss"), m("kssbbbbssss"), m("kSssswewssss"), m("kSsssssssssS"), m("kSssssssssSS"),
      m("kssssssssss"), m("ksssskkkkkk"), m("ksssktttttt"), m("ksssskttttt"), m("kssssskmmmm"), m("kSsssssskkk"),
      m("kSSsssssss"), m("kSSSsssss"), m("kkSSSSS"), m("kSsss"),
      m("kkcccccSss"), m("kcccccccccS"), m("kCcccccccccc"), m("kCcccccccccc"),
    ],
    intro: "Bugs are a feature. Shipping it to prod.",
    lines: ["Full self-debugging next year.", "We're taking these bugs to Mars.", "What if we just deleted the tests?", "I'm buying this website.", "Extremely hardcore bug mode."],
    defeat: "Fine. I'll buy a different game.",
  },
  {
    id: "sam",
    name: "Sam Saltman",
    pal: { ...SKIN, h: "#6b4a33", d: "#4a3222", H: "#8c6648", b: "#5a3d29", c: "#7b8776", C: "#5d6858", n: "#97a491" },
    face: [
      m("kk.kk"), "kkhkhhHhkhkk", "khhHhhhhHhhhhk", "khhhHHhhhhhhhhhk", m("kdhhhhhhh"), m("kdhhhhhhh"),
      m("kdhssssss"), m("khsssssss"), m("ksbbbbsss"), m("kSswwwwsss"), m("kSsweewsss"), m("kSswwwwssS"),
      m("kssssssSS"), m("kssssssss"), m("kssskssss"), m("ksssskkkk"), m("ksssssrrr"),
      m("kSssssss"), m("kSSssss"), m("kkSSSS"), m("kssss"),
      m("kccccCCss"), m("kccccccCnn"), m("kcccccccccc"), m("kCcccccccccc"), m("kCcccccccccc"),
    ],
    intro: "Feel the AGI.",
    lines: ["These bugs are emergent behavior.", "We'll need 7 trillion dollars to fix them.", "GPT-next fixes all of this. Trust me.", "Rolling out bugs to Pro users first."],
    defeat: "Good game. We'll iterate.",
    vs: { Codex: "Codex? You're supposed to be on my side.", "Gemini CLI": "Gemini? Who invited Google?" },
  },
  {
    id: "dario",
    name: "Dario Amodel",
    pal: { ...SKIN, q: curls, b: "#2b1d17", g: "#141414", G: "#bfe3ff", c: "#2a3f6b", C: "#1f2f52", n: "#4a63a0" },
    face: [
      m("kk..kk"), m("kqqkkqq"), m("kqqqqqqq"), m("kqqqqqqqq"), m("kqqqqqqqqq"), m("kqqqqqqqqqq"), m("kqqqqqqqqqqq"),
      m("kqqqqsssssss"), m("kqqqsbbbbbss"), m("kqqsgggggggs"), m("kqqsgswewsgg"), m("kqqsgGssssgs"), m("kqqsgggggggs"),
      m("kqSssssssssS"), m("kqSsssssssSS"), m("ksSssksssss"), m("kSsSsskkkkk"), m("kSsSssssss"),
      m("kSSsSsss"), m("kkSSSSS"), m("kSsss"),
      m("kccccnSs"), m("kccccccCnn"), m("kcccccccccc"), m("kCcccccccccc"), m("kCcccccccccc"),
    ],
    intro: "Have you considered the risks of these bugs?",
    lines: ["Let me write a 20,000 word essay about this bug.", "This bug is... misaligned.", "Responsible scaling of bugs, please.", "We should pause and think about this bug."],
    defeat: "That outcome was... aligned.",
    vs: { "Claude Code": "Claude? We need to talk about your alignment." },
  },
];
