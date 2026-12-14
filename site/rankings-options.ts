// What the rankings page knows before any data arrives: its fixed <select> options and the map's size.
// The build writes them into rankings.html, so the selects and the map have their final size on the first
// paint and nothing moves when the script runs (no layout shift); the script uses the same values.
import { grid } from "./world.ts";
import { escHTML as esc } from "../src/shared/format.ts";
import { AGENT_IDS, PUBLIC_AGENTS } from "../src/shared/known.ts";
import { METRICS, metrics } from "../src/shared/rankings.ts";

/** canvas pixels per map cell */
export const MAP_CELL = 6;
export const MAP_WIDTH = grid[0].length * MAP_CELL;
export const MAP_HEIGHT = grid.length * MAP_CELL;

export const option = (id: string, label: string) => `<option value="${esc(id)}">${esc(label)}</option>`;
export const agentName = (id: string) => PUBLIC_AGENTS.get(id) ?? "Other";
export const yearOptions = (now = new Date().getFullYear()) =>
  Array.from({ length: now - 2023 }, (_, i) => String(now - i)).map((y) => option(y, y)).join("");
export const metricOptions = () => metrics.map((m) => option(m, METRICS[m][0])).join("");
export const agentOptions = () => option("", "All agents") + AGENT_IDS.map((id) => option(id, agentName(id))).join("");
