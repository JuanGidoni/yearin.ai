// Number and name formatting shared by the terminal, the page and the video.
export const int = (n: number) => Math.round(n).toLocaleString("en-US");

export function compact(n: number, digits = 1): string {
  const a = Math.abs(n);
  const f = (v: number, s: string) => {
    const d = v >= 100 ? 0 : digits;
    return v.toFixed(d).replace(/\.0+$/, "") + s;
  };
  if (a >= 1e12) return f(n / 1e12, "T");
  if (a >= 1e9) return f(n / 1e9, "B");
  if (a >= 1e6) return f(n / 1e6, "M");
  if (a >= 1e4) return f(n / 1e3, "K");
  return int(n);
}

/** Exact dollars up to $999,999 (the video shrinks the font to fit), then $1.2M. */
export const money = (n: number) => (n >= 1e6 ? "$" + compact(n) : n >= 100 ? "$" + int(n) : "$" + n.toFixed(2));

export const pct = (x: number) => Math.round(x * 100) + "%";

export const hour12 = (h: number) => (h < 0 ? "—" : `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`);

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const shortDate = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return m >= 1 && m <= 12 && Number.isFinite(d) ? `${MONTHS[m - 1]} ${d}` : iso;
};

/** "3%" / "0.4%" from the fraction of people below you (0–1). */
export const topPctNum = (p: number) => {
  const v = (1 - p) * 100;
  return (v < 1 ? Math.max(0.1, Math.round(v * 10) / 10) : Math.max(1, Math.round(v))) + "%";
};

/** "Top 3%" from the fraction of people below you (0–1). */
export const topPct = (p: number) => "Top " + topPctNum(p);

/** Accent color at `t` brightness over dark gray/black (sequential ramp of one hue). */
export const shade = (hex: string, t: number) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(20 + (v - 20) * t);
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
};

const rampCache = new Map<string, readonly string[]>();
/** 5-step sequential heatmap palette for an accent color (cached). */
export const accentRamp = (hex: string): readonly string[] => {
  let hit = rampCache.get(hex);
  if (!hit) {
    hit = ["#141414", shade(hex, 0.3), shade(hex, 0.52), shade(hex, 0.76), hex];
    rampCache.set(hex, hit);
  }
  return hit;
};

/** Formats seconds as m:ss (e.g. 65 → "1:05"). */
export const formatTime = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** HTML-escapes text for safe interpolation into markup and attributes. */
export const escHTML = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let regionNames: Intl.DisplayNames | null | undefined;
/** Two-letter ISO region code → English country name (cached DisplayNames instance). */
export const countryName = (code: string) => {
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code) || code;
  } catch {
    return code;
  }
};

export function duration(ms: number) {
  const h = ms / 3600000;
  if (h >= 1) return `${h >= 10 ? Math.round(h) : h.toFixed(1).replace(/\.0$/, "")}h`;
  return `${Math.round(ms / 60000)}m`;
}

const CAP: Record<string, string> = { gpt: "GPT", glm: "GLM", oss: "OSS", qwq: "QwQ", ai: "AI", xai: "xAI", cli: "CLI" };

/** "claude-opus-5-5-20261101" → "Opus 5.5", "gpt-6.2-astra" → "GPT-6.2 Astra", "gemini-3-pro-preview" → "Gemini 3 Pro" */
export function prettyModel(id: string): string {
  let m = id.toLowerCase().trim();
  m = m.slice(m.lastIndexOf("/") + 1);
  m = m.replace(/\[[^\]]*\]$/, "").replace(/^((us|eu|apac|global)\.)?(anthropic|openai|google)\./, "");
  m = m.replace(/-20\d{6}$/, "").replace(/-20\d{2}-\d{2}-\d{2}$/, "").replace(/-(preview|latest|exp|thinking|free)(-\d+)?$/g, "");
  const claude = /^claude-(?:(\d+(?:[.-]\d+)?)-)?(opus|sonnet|haiku|fable|instant)(?:-(\d+(?:[.-]\d+)?))?/.exec(m);
  if (claude) {
    const ver = (claude[3] || claude[1] || "").replace("-", ".");
    return `${cap(claude[2])}${ver ? " " + ver : ""}`;
  }
  const gpt = /^gpt-?([\d.]+)(?:-(.+))?$/.exec(m);
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? " " + gpt[2].split("-").map(cap).join(" ") : ""}`;
  return m
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => CAP[w] || (/^\d/.test(w) ? w : /^[a-z]\d/.test(w) ? w.toUpperCase() : cap(w)))
    .join(" ")
    .replace(/\b(\d{1,2}) (\d{1,2})\b/g, "$1.$2");
}
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
