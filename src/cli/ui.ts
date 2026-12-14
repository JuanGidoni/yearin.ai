// Terminal UI without dependencies: brand colors, the shimmering pixel logo, a pixel progress loader,
// a checkbox list and a yes/no toggle. Falls back to plain text when the output is not a TTY.
import { emitKeypressEvents } from "node:readline";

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
const hideCursor = () => tty && write("\x1b[?25l");
const showCursor = () => tty && write("\x1b[?25h");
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

export interface Step {
  label: string;
  run: (update: (detail: string, progress?: number) => void) => Promise<unknown>;
  /** shown for at least this long so each step can be read */
  min?: number;
}

/** Runs steps one after another under the animated logo, each with a live detail and progress bar. */
export async function loader(title: string, steps: Step[]) {
  if (!tty) {
    console.log(`  ${title}`);
    for (const s of steps) {
      await s.run(() => {});
      console.log(`  ✓ ${s.label}`);
    }
    return;
  }
  hideCursor();
  const t0 = performance.now();
  const doneLines: string[] = [];
  let current = "", detail = "", progress = -1, drawn = 0;
  const draw = () => {
    const t = (performance.now() - t0) / 1000;
    const lines = [
      logo(t),
      "",
      `  ${dim(title)}`,
      "",
      ...doneLines,
      current ? `  ${lime(SPIN[Math.floor(t * 10) % 4])} ${current}${detail ? gray("  " + detail) : ""}` : "",
      progress >= 0 ? `    ${bar(progress)} ${gray(Math.round(progress * 100) + "%")}` : "",
    ];
    if (drawn) write(`\x1b[${drawn}A\x1b[0J`);
    const text = lines.join("\n") + "\n";
    write(text);
    drawn = text.split("\n").length - 1;
  };
  const timer = setInterval(draw, 60);
  try {
    for (const s of steps) {
      current = s.label;
      detail = "";
      progress = -1;
      const started = performance.now();
      await s.run((d, p) => {
        detail = d;
        if (p !== undefined) progress = p;
      });
      const left = (s.min ?? 220) - (performance.now() - started);
      if (left > 0) await new Promise((r) => setTimeout(r, left));
      doneLines.push(`  ${lime("✓")} ${s.label}${detail ? gray("  " + detail) : ""}`);
      current = "";
      progress = -1;
    }
  } finally {
    clearInterval(timer);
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
    drawn = text.split("\n").length - 1;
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
  const paint = redraw(() => {
    const rows = choices.map((c, i) => {
      const box = picked[i] ? lime("■") : gray("□");
      const label = i === cursor ? bold(c.label.padEnd(width)) : picked[i] ? c.label.padEnd(width) : gray(c.label.padEnd(width));
      return `  ${i === cursor ? lime("›") : " "} ${box} ${label}  ${gray(c.hint || "")}`;
    });
    const n = picked.filter(Boolean).length;
    return `  ${bold(question)}\n  ${gray("↑↓ move · space toggle · a all · enter confirm")}\n\n${rows.join("\n")}\n\n  ${gray(`${n} of ${choices.length} selected`)}\n`;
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
  showCursor();
  write("\n");
  return picked;
}

/** Yes/no toggle with a preselected answer; `extra` keys can show more information. */
export async function confirm(question: string, body: string[], yes: string, no: string, initial: boolean, extra?: Record<string, { label: string; show: () => string }>): Promise<boolean> {
  let value = initial;
  let note = "";
  hideCursor();
  const paint = redraw(() => {
    const y = value ? inverse(lime(` ${yes} `)) : gray(` ${yes} `);
    const n = !value ? inverse(` ${no} `) : gray(` ${no} `);
    const help = gray(`←→ choose · enter confirm${extra ? " · " + Object.entries(extra).map(([k, e]) => `${k} ${e.label}`).join(" · ") : ""}`);
    return `  ${bold(question)}\n${body.map((l) => "  " + l).join("\n")}\n\n  ${y}  ${n}\n  ${help}\n${note ? note + "\n" : ""}`;
  });
  paint();
  await keys((k) => {
    if (k === "left" || k === "right" || k === "tab" || k === "h" || k === "l") value = !value;
    else if (k === "y") value = true;
    else if (k === "n") value = false;
    else if (k === "return" || k === "enter") return true;
    else if (extra?.[k]) note = note ? "" : extra[k].show();
    paint();
  });
  showCursor();
  write("\n");
  return value;
}
