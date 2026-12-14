// Terminal UI without dependencies: brand colors, the shimmering pixel logo, a pixel progress loader,
// a checkbox list and a yes/no toggle. Falls back to plain text when the output is not a TTY.
import { emitKeypressEvents } from "node:readline";
import { stripVTControlCharacters } from "node:util";

export const tty = !!process.stdout.isTTY && !process.env.NO_COLOR;
export const interactive = !!process.stdin.isTTY && !!process.stdout.isTTY && !process.env.CI;

const ACC: [number, number, number][] = [
  [198, 244, 50], // lime
  [56, 217, 255], // cyan
  [167, 139, 255], // violet
  [255, 92, 214], // pink
  [255, 107, 53], // orange
  [255, 210, 63], // yellow
];
const rgb = (c: [number, number, number]) => (s: string) => (tty ? `\x1b[38;2;${c[0]};${c[1]};${c[2]}m${s}\x1b[39m` : s);
export const lime = rgb(ACC[0]);
export const cyan = rgb(ACC[1]);
export const violet = rgb(ACC[2]);
export const pink = rgb(ACC[3]);
const esc = (code: string, off: string) => (s: string | number) => (tty ? `\x1b[${code}m${s}\x1b[${off}m` : String(s));
export const dim = esc("2", "22");
export const bold = esc("1", "22");
export const gray = esc("90", "39");
export const inverse = esc("7", "27");

const out = process.stdout;
const write = (s: string) => out.write(s);
const hideCursor = () => interactive && write("\x1b[?25l");
const showCursor = () => interactive && write("\x1b[?25h");
process.on("exit", showCursor);

// ── logo ───────────────────────────────────────────────────────────────────────────
const GLYPHS: Record<string, string[]> = {
  n: ["1...1", "11..1", "1.1.1", "1..11", "1...1"],
  ".": [".", ".", ".", ".", "1"],
  i: ["111", ".1.", ".1.", ".1.", "111"],
  e: ["111", "1..", "11.", "1..", "111"],
  y: ["1.1", "1.1", ".1.", ".1.", ".1."],
  a: [".1.", "1.1", "111", "1.1", "1.1"],
  r: ["11.", "1.1", "11.", "1.1", "1.1"],
};
const LOGO = (() => {
  const rows = [0, 1, 2, 3, 4, 5].map((r) => [..."yearin.ai"].map((ch) => (GLYPHS[ch][r] || "...") + ".").join(""));
  const lines: string[] = [];
  for (let r = 0; r < 6; r += 2) {
    let line = "";
    for (let x = 0; x < rows[r].length; x++) {
      const top = rows[r][x] === "1", bot = rows[r + 1][x] === "1";
      line += top && bot ? "█" : top ? "▀" : bot ? "▄" : " ";
    }
    lines.push(line);
  }
  return lines;
})();

/** The pixel logo; `t` sweeps a band of brand colors across it (static white when t is undefined). */
export function logo(t?: number) {
  return LOGO.map((line) =>
    "  " +
    [...line]
      .map((ch, x) => {
        if (ch === " " || t === undefined || !tty) return ch;
        const k = x - ((t * 26) % (line.length + 8)) + 8;
        if (k < 0 || k > 8) return ch;
        return rgb(ACC[Math.floor(k / 1.5) % ACC.length])(ch);
      })
      .join(""),
  ).join("\n");
}

// ── loader ─────────────────────────────────────────────────────────────────────────
const BAR = 28;
/** A pixel progress bar painted with the brand colors. */
function bar(p: number) {
  const full = Math.round(Math.max(0, Math.min(1, p)) * BAR);
  let s = "";
  for (let i = 0; i < BAR; i++) s += i < full ? rgb(ACC[Math.floor((i / BAR) * ACC.length)])("█") : gray("░");
  return s;
}
const SPIN = ["▖", "▘", "▝", "▗"];

/** Numbered sections stay in the scrollback, even for an instant cache hit. */
export function stage(n: number, title: string) {
  console.log(`\n  ${cyan(String(n).padStart(2, "0"))}${gray("/04")}  ${bold(title)}`);
}

export async function progress<T>(label: string, run: (update: (detail: string, p: number) => void) => Promise<T>) {
  if (!interactive) {
    console.log(gray("         " + label));
    return run(() => {});
  }
  let detail = "", fraction = -1, tick = 0;
  let done = false;
  const draw = redraw(() => {
    if (done) return "";
    const status = fraction >= 0 ? `\n         ${bar(fraction)} ${gray(Math.round(fraction * 100) + "%")}` : "";
    return `      ${lime(SPIN[tick++ % 4])}  ${gray(label)} ${detail}${status}\n`;
  });
  hideCursor();
  draw();
  const timer = setInterval(draw, 80);
  try {
    return await run((d, p) => {
      detail = d;
      fraction = p;
    });
  } finally {
    clearInterval(timer);
    done = true;
    draw();
    showCursor();
  }
}

// ── prompts ────────────────────────────────────────────────────────────────────────
function keys(onKey: (name: string, ctrl: boolean) => boolean | void): Promise<void> {
  return new Promise((resolve) => {
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode?.(true);
    process.stdin.resume();
    const handler = (str: string, key: { name?: string; ctrl?: boolean }) => {
      const name = key?.name || str;
      if (key?.ctrl && name === "c") {
        process.stdin.setRawMode?.(false);
        showCursor();
        write("\n");
        process.exit(130);
      }
      if (onKey(name, !!key?.ctrl)) {
        process.stdin.off("keypress", handler);
        process.stdin.setRawMode?.(false);
        process.stdin.pause();
        resolve();
      }
    };
    process.stdin.on("keypress", handler);
  });
}

function redraw(render: () => string) {
  let drawn = 0;
  return () => {
    if (drawn) write(`\x1b[${drawn}A\x1b[0J`);
    const text = render();
    write(text);
    // A wrapped line occupies more than one terminal row. Exclude ANSI colors.
    const width = out.columns || 80;
    drawn = stripVTControlCharacters(text).split("\n").slice(0, -1)
      .reduce((n, line) => n + Math.max(1, Math.ceil([...line].length / width)), 0);
  };
}

export interface Choice {
  label: string;
  hint?: string;
  checked: boolean;
}

/** Checkbox list: ↑/↓ to move, space to toggle, a for all, enter to confirm. */
export async function checklist(question: string, choices: Choice[]): Promise<boolean[]> {
  let cursor = 0;
  const picked = choices.map((c) => c.checked);
  hideCursor();
  const width = Math.max(...choices.map((c) => c.label.length));
  let done = false;
  const paint = redraw(() => {
    if (done) return "";
    const rows = choices.map((c, i) => {
      const box = picked[i] ? lime("■") : gray("□");
      const label = i === cursor ? bold(c.label.padEnd(width)) : picked[i] ? c.label.padEnd(width) : gray(c.label.padEnd(width));
      return `     ${i === cursor ? lime("›") : " "} ${box} ${label}  ${gray(c.hint || "")}`;
    });
    const n = picked.filter(Boolean).length;
    return `         ${gray(question)}\n${rows.join("\n")}\n         ${gray(`${n}/${choices.length} · ↑↓ move · Space toggle · a all · Enter confirm`)}\n`;
  });
  paint();
  await keys((k) => {
    if (k === "up" || k === "k") cursor = (cursor - 1 + choices.length) % choices.length;
    else if (k === "down" || k === "j") cursor = (cursor + 1) % choices.length;
    else if (k === "space") picked[cursor] = !picked[cursor];
    else if (k === "a") {
      const all = picked.every(Boolean);
      picked.fill(!all);
    } else if (k === "return" || k === "enter") {
      if (!picked.some(Boolean)) picked[cursor] = true; // never empty
      return true;
    }
    paint();
  });
  done = true;
  paint();
  showCursor();
  return picked;
}

/** The highlighted choice is only submitted on Enter. D toggles the field list. */
export async function confirm(hint: string, yes: string, no: string, details: string[]): Promise<boolean> {
  let value = true;
  let expanded = false;
  let done = false;
  const choice = (text: string, selected: boolean) => {
    if (!selected) return gray(` ${text} `);
    return tty ? inverse(lime(` ${text} `)) : `[${text}]`;
  };
  const paint = redraw(() => {
    if (done) return "";
    const lines = [
      `         ${gray(hint)}`,
      ...(expanded ? details.map(d => `         ${gray(d)}`) : []),
      "",
      `         ${choice(yes, value)}  ${choice(no, !value)}`,
      `         ${gray("← → choose  ·  Enter confirm  ·  d " + (expanded ? "less" : "details"))}`,
    ];
    return lines.join("\n") + "\n";
  });
  hideCursor();
  try {
    paint();
    await keys((k) => {
      if (k === "tab") value = !value;
      else if (k === "left" || k === "h" || k === "y") value = true;
      else if (k === "right" || k === "l" || k === "n") value = false;
      else if (k === "return" || k === "enter") return true;
      else if (k === "d") expanded = !expanded;
      else return;
      paint();
    });
    return value;
  } finally {
    done = true;
    paint();
    showCursor();
  }
}
