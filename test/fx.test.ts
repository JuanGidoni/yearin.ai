import { expect, test } from "bun:test";
import { demoStats } from "../site/demo.ts";
import { effectNotes, SPARKS } from "../src/video/fx.ts";
import { BEAT, buildTimeline } from "../src/video/render.ts";

test("effects follow the picture in each track's key and keep the breath before the burst", () => {
  for (const [track, sparks] of Object.entries(SPARKS) as ["pixel" | "neon", number[]][]) {
    const scale = new Set(sparks.map((p) => p % 12));
    for (let mask = 0; mask < 4; mask++) {
      const stats = demoStats();
      if (mask & 1) stats.peakHour = -1;
      if (mask & 2) {
        stats.favoritePrompt = null;
        for (const key of Object.keys(stats.words) as (keyof typeof stats.words)[]) stats.words[key] = 0;
      }
      const { scenes, duration } = buildTimeline(stats, { showCost: true, showProject: false, music: track });
      const notes = effectNotes(scenes, sparks);
      // every rolling counter starts ticking as it starts rolling
      for (const s of scenes)
        for (const f of s.fx.filter((f) => f.kind === "count"))
          expect(notes.some((n) => n.part === "tick" && Math.abs(n.at - (s.start + f.from)) < 0.05)).toBe(true);
      expect(notes.filter((n) => n.pitch).every((n) => scale.has(n.pitch % 12))).toBe(true);
      const burst = scenes.find((s) => s.id === "archetype")!.start;
      expect(notes.every((n) => n.at >= burst || n.at + n.length <= burst - BEAT + 1e-9)).toBe(true);
      expect(notes.every((n) => n.at >= 0 && n.at + n.length <= duration + 1e-9)).toBe(true);
    }
  }
});
