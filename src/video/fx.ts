// Low sound effects that follow the picture rather than the beat, for every soundtrack: ticks that slow down
// with a rolling counter, chip chatter while pixel text comes in, the intro's settling static and the
// achievement burst. The moments come from the scenes (Timeline fx), the pitches from the track's key.
import { BEAT, type Timeline } from "./render.ts";

export type Effect = "tick" | "chirp" | "crackle" | "fizz";
/** at and length in seconds; pitch in MIDI (0 for noise) */
export type EffectNote = { part: Effect; at: number; pitch: number; length: number; level: number };

/** A pentatonic scale per track, low to high, so the blips never clash with the song. */
export const SPARKS = {
  pixel: [81, 83, 86, 88, 90, 93, 95, 98], // D major
  neon: [81, 84, 86, 88, 91, 93, 96, 98], // A minor
};

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function effectNotes(scenes: Timeline["scenes"], sparks: number[]): EffectNote[] {
  const notes: EffectNote[] = [];
  const high = sparks.slice(2);
  for (const [i, { start, end, fx }] of scenes.entries()) {
    // like the music, they leave the beat before the achievements burst silent
    const stop = end - (scenes[i + 1]?.id === "archetype" ? BEAT : 0);
    const add = (part: Effect, sec: number, pitch: number, length: number, level: number) => {
      const at = start + sec;
      const span = Math.min(length, stop - at);
      if (span > 0.02 && level > 0) notes.push({ part, at, pitch, length: span, level });
    };
    fx.forEach(({ kind, from, to }, f) => {
      const len = to - from;
      const rnd = (k: number) => hash(i * 977 + f * 131 + k);
      const spark = (k: number) => high[Math.floor(rnd(k + 50) * high.length)];
      if (kind === "count") {
        // a tick each time the rolling number covers another 1/18 of the way: a rattle that slows to a stop
        let last = -1;
        let n = 0;
        for (let k = 1; k < 18; k++) {
          const t = from + (len * -Math.log2(1 - k / 18)) / 10;
          if (t - last < 0.045) continue;
          last = t;
          add("tick", t, sparks[Math.min(n++, sparks.length - 1)], 0.025, 0.45 + k / 40);
        }
      } else if (kind === "glyphs") {
        // chip chatter while the pixels of a word come in, thinning out as it fills
        const n = Math.max(3, Math.round(len * 22));
        for (let k = 0; k < n; k++) add("chirp", from + len * ((k + rnd(k)) / n) ** 1.4, spark(k), 0.03, 0.9 - (0.6 * k) / n);
      } else if (kind === "static") {
        // the noise flickers at 10 fps and dies down as it settles into the wordmark
        for (let t = from; t < to; t += 0.1) add("crackle", t, 0, 0.05, 1 - (t - from) / len);
      } else {
        // the burst: a fizz falling away and sparks flying out, most of them early
        add("fizz", from, 0, len, 1);
        for (let k = 0; k < 14; k++) add("chirp", from + len * ((k + rnd(k)) / 14) ** 2, spark(k) - (k % 3 ? 12 : 0), 0.04, 1 - k / 16);
      }
    });
  }
  return notes;
}
