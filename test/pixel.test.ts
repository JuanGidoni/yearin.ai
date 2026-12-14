import { expect, test } from "bun:test";
import { demoStats } from "../site/demo.ts";
import { pixelScore } from "../src/video/pixel.ts";
import { BEAT, buildTimeline, type VideoOptions } from "../src/video/render.ts";

const options: VideoOptions = { showCost: true, showProject: false, music: "pixel" };

test("pixel accents follow the animation clock across all optional scene combinations", () => {
  for (let mask = 0; mask < 16; mask++) {
    const stats = demoStats();
    if (mask & 1) stats.peakHour = -1;
    if (mask & 2) stats.agents = stats.models = [];
    if (mask & 4) {
      stats.favoritePrompt = null;
      for (const key of Object.keys(stats.words) as (keyof typeof stats.words)[]) stats.words[key] = 0;
    }
    const { scenes, duration } = buildTimeline(stats, { ...options, showCost: !(mask & 8) });
    const notes = pixelScore(scenes);
    const accents = notes.filter((n) => n.part === "lead" || n.part === "bell").map((n) => n.at);
    for (const scene of scenes) {
      for (const t of scene.reveals) expect(accents).toContain(scene.start + t);
    }
    const burst = scenes.find((sc) => sc.id === "archetype")!.start;
    expect(notes.every((n) => n.at >= burst || n.at + n.length <= burst - BEAT)).toBe(true);
    expect(notes.every((n) => n.at >= 0 && n.length > 0 && n.at + n.length <= duration)).toBe(true);
  }
});

test("changing the peak hour and crew changes the notes even when the cuts stay put", () => {
  const stats = demoStats();
  const full = buildTimeline(stats, options);
  stats.peakHour = 0;
  stats.agents = stats.agents.slice(0, 2);
  const shorterList = buildTimeline(stats, options);
  expect(shorterList.cues).toEqual(full.cues);
  const bells = pixelScore(shorterList.scenes).filter((n) => n.part === "bell");
  const inScene = (id: string) => {
    const { start, end } = shorterList.scenes.find((s) => s.id === id)!;
    return bells.filter((n) => n.at >= start && n.at < end).map((n) => n.at - start);
  };
  expect(inScene("hours")[0]).toBeCloseTo(0.375);
  expect(inScene("crew")).toHaveLength(2);
});
