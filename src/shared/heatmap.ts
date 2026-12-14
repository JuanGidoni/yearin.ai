// Shared daily activity heatmap grid calculation for the web page and video renderer.
import type { Stats } from "./types.ts";

export interface HeatCell {
  date: string;
  col: number;
  row: number;
  level: number;
  streak: boolean;
  day?: Stats["days"][number];
}

export interface HeatmapData {
  cells: HeatCell[];
  /** Week-column index for each month 0..11 (DST-safe). */
  monthCols: number[];
}

const dayScore = (d: Stats["days"][number]) => d.prompts * 4 + d.messages * 0.2 + d.tokens / 2e6;

export function buildHeatmap(s: Stats): HeatmapData {
  const year = s.year;
  const start = new Date(year, 0, 1);
  const offset = start.getDay();
  const byDate = new Map(s.days.map((d) => [d.date, d]));
  const vals = s.days
    .map(dayScore)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const q = (f: number) => vals[Math.floor((vals.length - 1) * f)] || 0;
  const qs = [q(0.25), q(0.5), q(0.8)];
  // Math.round avoids off-by-one errors across DST or timezone-offset transitions.
  const daysInYear = Math.round((new Date(year + 1, 0, 1).getTime() - start.getTime()) / 86400000);
  const streak = s.streak;
  const hasStreak = streak.longest > 1;
  const cells: HeatCell[] = [];
  for (let i = 0; i < daysInYear; i++) {
    const d = new Date(year, 0, 1 + i);
    const date = `${year}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const idx = i + offset;
    const day = byDate.get(date);
    const sc = day ? dayScore(day) : 0;
    const level = sc <= 0 ? 0 : sc <= qs[0] ? 1 : sc <= qs[1] ? 2 : sc <= qs[2] ? 3 : 4;
    cells.push({
      date,
      col: Math.floor(idx / 7),
      row: idx % 7,
      level,
      streak: hasStreak && date >= streak.start && date <= streak.end,
      day,
    });
  }
  const startMs = start.getTime();
  const monthCols = Array.from({ length: 12 }, (_, m) => Math.floor((Math.round((new Date(year, m, 1).getTime() - startMs) / 86400000) + offset) / 7));
  return { cells, monthCols };
}
