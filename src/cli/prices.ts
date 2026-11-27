import table from "./prices.json" with { type: "json" };
import type { Usage } from "./collector.ts";

const T = table as unknown as Record<string, [number, number, number, number]>;

/** "us.anthropic.claude-opus-5-5-20261001[1m]" → "claude-opus-5-5" */
export function normModel(id: string): string {
  let m = id.toLowerCase().trim();
  m = m.slice(m.lastIndexOf("/") + 1);
  m = m.replace(/\[[^\]]*\]$/, "").replace(/:[a-z0-9-]+$/, "").replace(/@.*$/, "");
  m = m.replace(/^((us|eu|apac|au|jp|global|ca|in|sa|me|af|il|uk)\.)?((anthropic|openai|google|meta|mistral|moonshotai|moonshot|zai|minimax|deepseek|qwen|cohere|amazon|ai21|xai|writer|nvidia)\.)/, "");
  m = m.replace(/-(v\d+(:\d+)?)$/, "").replace(/-20\d{6}$/, "").replace(/-20\d{2}-\d{2}-\d{2}$/, "").replace(/-latest$/, "");
  return m;
}

const FAMILY: [RegExp, string][] = [
  [/opus/, "claude-opus"],
  [/sonnet/, "claude-sonnet"],
  [/haiku/, "claude-haiku"],
  [/fable/, "claude-fable"],
  [/gpt-?6/, "gpt-6"],
  [/gpt-?5/, "gpt-5"],
  [/codex/, "gpt-5"],
  [/^gpt-?\d/, "gpt"],
  [/gemini.*flash/, "gemini-flash"],
  [/gemini/, "gemini-pro"],
  [/grok/, "grok"],
  [/kimi|k2/, "kimi"],
  [/glm/, "glm"],
  [/qwen|coder-model/, "qwen"],
  [/deepseek/, "deepseek"],
  [/minimax/, "minimax"],
];

const cache = new Map<string, [number, number, number, number] | null>();
export function priceOf(model: string): [number, number, number, number] | null {
  let hit = cache.get(model);
  if (hit !== undefined) return hit;
  const k = normModel(model);
  hit = T[k] ?? null;
  // progressively drop trailing segments: gpt-6.2-astra-high → gpt-6.2-astra → gpt-6.2
  for (let s = k; !hit && s.includes("-"); ) {
    s = s.slice(0, s.lastIndexOf("-"));
    hit = T[s] ?? null;
  }
  if (!hit) {
    // newest priced model of the same family (keys sorted so the highest version wins)
    const fam = FAMILY.find(([rx]) => rx.test(k));
    if (fam) {
      const small = /(mini|nano|lite)/.test(k);
      const keys = Object.keys(T).filter((x) => fam[0].test(x) && !/(image|audio|tts|realtime|embed|transcribe|search|live)/.test(x) && /(mini|nano|lite)/.test(x) === small);
      keys.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
      hit = keys.length ? T[keys[0]] : null;
    }
  }
  cache.set(model, hit);
  return hit;
}

export function costOf(model: string, u: Usage): number {
  const p = priceOf(model);
  if (!p) return 0;
  return (u.input * p[0] + u.output * p[1] + u.cacheRead * p[2] + u.cacheWrite * p[3]) / 1e6;
}
