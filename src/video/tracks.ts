export type TrackId = "pixel" | "neon" | "none";
export const DEFAULT_TRACK: TrackId = "neon";
export const TRACKS: { id: TrackId; name: string }[] = [
  { id: "pixel", name: "8-bit" },
  { id: "neon", name: "Neon" },
  { id: "none", name: "No music" },
];
