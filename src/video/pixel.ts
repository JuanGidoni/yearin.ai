// The score of the 8-bit soundtrack: a little chiptune song in D major at 120 BPM, laid over the scenes like
// a film cue. Intro → verse (tokens, cost, days) → night interlude (hours) → lift (crew, craft) → build
// (habits) → chorus (achievements) → outro (summary). The hook is teased in the intro, sung in full at the
// achievements and resolved at the end.
// Each scene is a whole phrase from a downbeat and ends on a chord that leads into any scene that can follow
// it, so dropping an optional stat never breaks the harmony. Scenes of 7 beats end with a short fill and the
// scene before the chorus leaves its last beat silent: every scene change lands on a downbeat, and the burst
// of the achievements lands after a breath. Every reveal of render.ts gets a note right on it.
import { BEAT, type Timeline } from "./render.ts";

export type Part = "lead" | "alto" | "bell" | "stab" | "pad" | "bass" | "kick" | "snare" | "hat" | "crash" | "swish";
/** at and length in seconds; pitch in MIDI */
export type Note = { part: Part; at: number; pitch: number; length: number; level: number };
type Phrase = [beat: number, pitch: number, beats: number, level?: number][];
type Chord = { root: number; tones: number[] };

// Triangle-bass root, then the close voicing that stabs and pads play.
const chord = (root: number, ...tones: number[]): Chord => ({ root, tones });
const D = chord(38, 66, 69, 74);
const D_Fs = chord(42, 66, 69, 74);
const Em7 = chord(40, 64, 67, 71, 74);
const Fsm7 = chord(42, 66, 69, 73, 76);
const G = chord(43, 67, 71, 74);
const A = chord(45, 64, 69, 73);
const A_Cs = chord(37, 64, 69, 73);
const Bm = chord(47, 66, 71, 74);
const Bm_low = chord(35, 66, 71, 74);

const [D4, Fs4, A4, B4, Cs5, D5, E5, Fs5, G5, A5, B5, Cs6, D6, E6] = [62, 66, 69, 71, 73, 74, 76, 78, 79, 81, 83, 85, 86, 88];
const KEY = [1, 2, 4, 6, 7, 9, 11];
/** The note a third below in D major, for the second voice. */
const third = (p: number) => {
  let q = p;
  for (let steps = 0; steps < 2; ) if (KEY.includes(--q % 12)) steps++;
  return q;
};

// Two bars, the second a step-down echo of the first: D A/C# | Bm G A.
const HOOK: Phrase = [
  [0, Fs5, 0.75], [0.75, E5, 0.25], [1, Fs5, 0.5], [1.5, A5, 0.5], [2, E5, 1], [3, Cs5, 0.5], [3.5, E5, 0.5],
  [4, D5, 0.75], [4.75, Cs5, 0.25], [5, D5, 0.5], [5.5, Fs5, 0.5], [6, G5, 0.5], [6.5, Fs5, 0.5], [7, E5, 1],
];

const eighths = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 2) }, (_, k) => from + k / 2);
const sixteenths = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 4) }, (_, k) => from + k / 4);
/** Seconds into the scene → beats, on the 16th grid. */
const beat16 = (sec: number) => Math.round((sec / BEAT) * 4) / 4;

export function pixelScore(scenes: Timeline["scenes"]): Note[] {
  const notes: Note[] = [];
  for (const [i, { id, start, end, reveals }] of scenes.entries()) {
    const beats = Math.round((end - start) / BEAT);
    const stop = scenes[i + 1]?.id === "archetype" ? beats - 1 : beats;
    let changes: [number, Chord][] = [[0, D]];
    const chordAt = (b: number) => changes.reduce((c, [at, x]) => (at <= b + 1e-6 ? x : c), changes[0][1]);
    /** Beats in, beats long; nothing sounds past the scene's last musical beat. */
    const add = (part: Part, b: number, pitch: number, length: number, level = 1) => {
      const span = Math.min(length, stop - b) * BEAT;
      if (span > 0.02 && level > 0) notes.push({ part, at: start + b * BEAT, pitch, length: span, level });
    };
    const harmony = (...c: [number, Chord][]) => void (changes = c);
    /** Each chord in [from, to) with its own start and length. */
    const spans = (from: number, to: number) => {
      const marks = [from, ...changes.map(([b]) => b).filter((b) => b > from && b < to)];
      return marks.map((b, k) => [b, (marks[k + 1] ?? to) - b, chordAt(b)] as const);
    };
    const sing = (phrase: Phrase, level = 1, part: Part = "lead") => {
      for (const [b, p, l, v = 1] of phrase) add(part, b, p, l, v * level);
    };
    const bass = (style: "hold" | "bounce" | "drive" | "pedal", from: number, to: number, level = 1) => {
      if (style === "hold") for (const [b, l, c] of spans(from, to)) add("bass", b, c.root, l - 0.1, level);
      else
        for (const b of eighths(from, to)) {
          const { root } = chordAt(b);
          const k = Math.round(b * 2) % 4;
          // bounce: root, octave, rest, root every half bar; drive: octaves in eighths; pedal: a crescendo
          if (style === "bounce") k !== 2 && add("bass", b, k === 1 ? root + 12 : root, 0.4, level * (k ? 0.8 : 1));
          else if (style === "drive") add("bass", b, k % 2 ? root + 12 : root, 0.4, level * (k % 2 ? 0.8 : 1));
          else add("bass", b, k % 2 ? root + 12 : root, 0.3, level * (0.55 + (0.45 * (b - from)) / (to - from)));
        }
    };
    const stabs = (list: number[], level = 1, length = 0.3) => {
      for (const b of list) for (const p of chordAt(b).tones) add("stab", b, p, length, level);
    };
    const pad = (from: number, to: number, level = 1) => {
      for (const [b, l, c] of spans(from, to)) for (const p of c.tones) add("pad", b, p, l, level);
    };
    const drums = (kick: number[], snare: number[], hat: number[], level = 1) => {
      for (const b of kick) add("kick", b, 0, 0.5, level * (b % 2 ? 0.8 : 1));
      for (const b of snare) add("snare", b, 0, 0.5, level);
      // offbeat eighths lead the hats, sixteenths stay in the background
      for (const b of hat) add("hat", b, 0, 0.12, level * (b % 1 === 0.5 ? 0.9 : b % 1 ? 0.45 : 0.6));
    };
    const roll = (from: number, to: number, step: number, lo: number, hi: number) => {
      const n = Math.round((to - from) / step);
      for (let k = 0; k < n; k++) add("snare", from + k * step, 0, 0.5, lo + ((hi - lo) * k) / Math.max(1, n - 1));
    };
    const bells = (list: number[], pitches: number[], level = 1) => list.forEach((b, k) => add("bell", b, pitches[k % pitches.length], 0.9, level));
    /** Two quick notes a fourth apart: the sound of a counter hitting its number. */
    const coin = (b: number, pitch: number, level = 1) => {
      add("bell", b, pitch - 5, 0.12, level * 0.8);
      add("bell", b + 0.125, pitch, 1.4, level);
    };
    const shown = reveals.map(beat16);

    // A soft whoosh under the first half of the pixel wipe (render.ts WIPE = 0.22 s), but not into the breath.
    if (i && id !== "archetype") add("swish", -0.44, 0, 0.44, 1);

    switch (id) {
      case "intro":
        // Power on: an arpeggio rises while the pixels settle into the wordmark, which lands on beat 2.
        [D4, Fs4, A4, D5, Fs5, A5, D6].forEach((p, k) => add("bell", 0.25 + k * 0.25, p, 0.6, 0.3 + k * 0.08));
        harmony([2, G], [4, A]);
        pad(2, 6, 0.8);
        bass("hold", 2, 6, 0.8);
        add("crash", 2, 0, 4, 0.45);
        add("kick", 2, 0, 0.5, 0.8);
        sing([[2, Fs5, 0.75], [2.75, E5, 0.25], [3, Fs5, 0.5], [3.5, A5, 0.5], [4, E5, 1.25]], 0.85);
        roll(5, 6, 0.25, 0.25, 0.6);
        break;
      case "tokens":
        harmony([0, D], [4, G], [6, A]);
        bass("bounce", 0, 8);
        stabs([0, 1.5, 3, 4, 5.5, 7]);
        drums([0, 2.5, 4, 6.5], [1, 3, 5, 7], eighths(0, 8));
        sing([[0, A4, 0.5], [0.5, D5, 0.5], [1, Fs5, 0.75], [1.75, E5, 0.25], [2, D5, 0.5], [2.5, E5, 0.5], [3, Fs5, 1],
          [5.5, G5, 0.5], [6, E5, 0.75], [6.75, Fs5, 0.25], [7, E5, 0.5], [7.5, Cs5, 0.5]]);
        // The counter lands on the downbeat with a coin, then the bar below splits in three.
        coin(shown[0], D6);
        bells([0, 0.25, 0.5].map((d) => shown[1] + d), [G5, B5, D6], 0.6);
        break;
      case "cost":
        harmony([0, Bm], [2, G], [4, A]);
        bass("bounce", 0, 7);
        stabs([0, 1.5, 3, 4, 5.5]);
        drums([0, 2.5, 4], [1, 3, 5], eighths(0, 6));
        roll(6, 7, 0.25, 0.35, 0.8);
        sing([[0, Fs5, 0.75], [0.75, E5, 0.25], [1, D5, 0.5], [1.5, B4, 0.5], [2, D5, 1.5], [4, Cs5, 0.5], [4.5, E5, 0.5], [5, A5, 1]]);
        // a ring per model, from the priciest down
        bells(shown, [D6, B5, G5], 0.7);
        break;
      case "days": {
        harmony([0, D_Fs], [4, G], [6, A]);
        bass("bounce", 0, 8);
        stabs([0, 1.5, 3, 4, 5.5, 7]);
        drums([0, 2.5, 4, 6.5], [1, 3, 5, 7], eighths(0, 8));
        sing([[0, D5, 0.5], [0.5, Fs5, 0.5], [1, A5, 2], [3, Fs5, 0.5], [3.5, E5, 0.5],
          [4, D5, 0.75], [4.75, E5, 0.25], [5, G5, 0.5], [5.5, Fs5, 0.5], [6, E5, 0.75], [6.75, Fs5, 0.25], [7, E5, 0.5], [7.5, Cs5, 0.5]]);
        // glitter that runs with the calendar, from its first column to the last
        const run = [A4, D5, B4, E5, D5, Fs5, E5, A5, Fs5, B5, A5, D6];
        const glitter = sixteenths(shown[0], shown[1]);
        glitter.forEach((b, k) => add("bell", b, run[k % run.length], 0.5, 0.2 + 0.3 * Math.sin((Math.PI * (k + 0.5)) / glitter.length)));
        add("bell", shown[1], B5, 1.2, 0.6);
        break;
      }
      case "hours": {
        // Night: half time, a pad instead of stabs, long notes with their echo.
        harmony([0, Em7], [4, Fsm7]);
        pad(0, 7, 0.7);
        bass("hold", 0, 7, 0.6);
        drums([0, 4], [2], [0, 1, 2, 3, 4, 5], 0.7);
        roll(6, 7, 0.25, 0.3, 0.7);
        sing([[0, B5, 1.5], [1.5, A5, 0.5], [2, G5, 1], [3, E5, 0.5], [3.5, Fs5, 0.5], [4, A5, 1], [5, Fs5, 0.5], [5.5, E5, 0.5], [6, Cs5, 1]], 0.8);
        // a soft run while the 24 bars rise (1/32 s apart), and a ring right on the peak hour's bar
        sixteenths(shown[0], shown[0] + 1.5).forEach((b, k) => add("bell", b, [B4, D5, E5, G5, A5, B5][k % 6], 0.5, 0.2));
        add("bell", reveals[1] / BEAT, E6, 1.4, 0.8);
        break;
      }
      case "crew":
        // The lift: driving bass, offbeat stabs, busier hats. A ring per row climbs the chord.
        harmony([0, G], [4, A]);
        add("crash", 0, 0, 4, 0.6);
        bass("drive", 0, 8);
        stabs(eighths(0, 8).filter((b) => b % 1), 0.8, 0.25);
        drums([0, 1.5, 2.5, 4, 5.5, 6.5], [1, 3, 5, 7], sixteenths(0, 8));
        bells(shown, [D5, Fs5, G5, B5, D6], 0.7);
        sing([[3, B4, 0.5], [3.5, D5, 0.5], [4, E5, 0.75], [4.75, Fs5, 0.25], [5, A5, 0.75], [5.75, B5, 0.25], [6, Cs6, 1], [7, B5, 0.5], [7.5, A5, 0.5]]);
        break;
      case "craft":
        harmony([0, Bm], [4, Em7], [6, A]);
        bass("drive", 0, 8);
        stabs(eighths(0, 8).filter((b) => b % 1), 0.8, 0.25);
        drums([0, 1.75, 2.5, 4, 5.75, 6.5], [1, 3, 5], sixteenths(0, 7));
        roll(7, 8, 0.25, 0.4, 0.85);
        sing([[0, Fs5, 0.75], [0.75, E5, 0.25], [1, D5, 0.5], [1.5, Fs5, 0.5], [2, B5, 1], [3, A5, 0.5],
          [5, G5, 0.5], [5.5, Fs5, 0.5], [6, E5, 0.75], [6.75, Fs5, 0.25], [7, E5, 1]]);
        // a ring per tool
        bells(shown, [B5, D6, E6], 0.7);
        break;
      case "habits":
        // The build. Stop time: each habit lands on an offbeat with a chord, a kick and a ring...
        harmony([0, G], [4, A]);
        pad(0, 4, 0.5);
        add("bass", 0, G.root, 0.45);
        drums([0], [], [1, 2, 3], 0.7);
        for (const b of shown.filter((b) => b < 4)) {
          stabs([b], 1, 0.35);
          add("kick", b, 0, 0.5, 0.6);
          add("bass", b, chordAt(b).root, 0.4);
        }
        bells(shown, [D5, E5, G5, A5, Cs6], 0.75);
        // ...then a snare roll, a rising line and a pedal bass into a beat of silence before the chorus.
        bass("pedal", 4, 8, 0.9);
        drums([4, 5, 6, 7], [], [], 0.85);
        roll(4, 6, 0.5, 0.3, 0.5);
        roll(6, 8, 0.25, 0.5, 1);
        sing([[5, Cs5, 0.5], [5.5, D5, 0.5], [6, E5, 0.5], [6.5, Fs5, 0.5], [7, G5, 0.5], [7.5, A5, 0.5]], 0.85);
        break;
      case "archetype": {
        // The chorus, with the burst of the main achievement.
        harmony([0, D], [2, A_Cs], [4, Bm_low], [6, G], [7, A]);
        add("crash", 0, 0, 4, 1);
        sing(HOOK, 1.05);
        sing(HOOK.map(([b, p, l]) => [b, third(p), l]), 0.6, "alto");
        bass("drive", 0, 8);
        stabs([0, 1.5, 3, 4, 5.5, 7]);
        drums([0, 1.75, 2.5, 4, 5.75, 6.5], [1, 3, 5, 7], eighths(0, 7.5).filter((b) => b !== 3.5));
        add("hat", 3.5, 0, 0.5, 0.8);
        roll(7.5, 8, 0.25, 0.5, 0.8);
        // a sparkle per badge as the grid falls into place (32nds, not snapped)
        const ladder = [A4, Cs5, E5, Cs5, E5, A5, E5, A5, Cs6, A5, Cs6, E6];
        reveals.forEach((sec, k) => add("bell", sec / BEAT, ladder[k % ladder.length], 0.4, 0.28));
        break;
      }
      case "summary":
        // The outro recalls the hook and resolves it on the downbeat where the link appears.
        harmony([0, G], [2, A], [4, D]);
        bass("bounce", 0, 4);
        bass("hold", 4, 10, 0.9);
        stabs([0, 1.5, 3]);
        pad(4, 10, 0.9);
        drums([0, 2.5, 4], [1, 3], eighths(0, 4), 0.85);
        add("crash", 4, 0, 4, 0.7);
        sing([[0, Fs5, 0.75], [0.75, E5, 0.25], [1, Fs5, 0.5], [1.5, A5, 0.5], [2, E5, 1], [3, E5, 0.5], [3.5, Cs5, 0.5], [4, D5, 3]], 0.95);
        add("alto", 4, A4, 3, 0.55);
        // a ring per stat card, then the last chord rings out
        bells(shown, [B4, D5, G5, B5, Cs6, E6], 0.5);
        add("bell", 4, D6, 2, 0.75);
        [D5, Fs5, A5, D6, A5, Fs5, D5, A4].forEach((p, k) => add("bell", 5 + k * 0.5, p, 0.8, 0.4 * (1 - k / 9)));
        break;
    }

  }
  return notes;
}
