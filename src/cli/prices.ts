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

export const isKnownModel = (id: string) => Object.hasOwn(T, id);
const PRICE_KEYS = Object.keys(T);
const EXCLUDE_NON_CHAT = /(image|audio|tts|realtime|embed|transcribe|search|live)/;
const SMALL_RX = /(mini|nano|lite)/;
const familyCache = new Map<string, [number, number, number, number] | null>();
const cache = new Map<string, [number, number, number, number] | null>();

export function priceOf(model: string): [number, number, number, number] | null {
  let hit = cache.get(model);
  if (hit !== undefined) return hit;
  const k = normModel(model);
  hit = isKnownModel(k) ? T[k] : null;
  // progressively drop trailing segments: gpt-6.2-astra-high → gpt-6.2-astra → gpt-6.2
  for (let s = k; !hit && s.includes("-"); ) {
    s = s.slice(0, s.lastIndexOf("-"));
    hit = isKnownModel(s) ? T[s] : null;
  }
  if (!hit) {
    // newest priced model of the same family (keys sorted so the highest version wins)
    const famIdx = FAMILY.findIndex(([rx]) => rx.test(k));
    if (famIdx >= 0) {
      const small = SMALL_RX.test(k);
      const fk = `${famIdx}:${small ? 1 : 0}`;
      let fHit = familyCache.get(fk);
      if (fHit === undefined) {
        const rx = FAMILY[famIdx][0];
        const keys = PRICE_KEYS.filter((x) => rx.test(x) && !EXCLUDE_NON_CHAT.test(x) && SMALL_RX.test(x) === small);
        keys.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
        fHit = keys.length ? T[keys[0]] : null;
        familyCache.set(fk, fHit);
      }
      hit = fHit;
    }
  }
  if (cache.size < 1024) cache.set(model, hit);
  return hit;
}

export function costOf(model: string, u: Usage): number {
  const p = priceOf(model);
  if (!p) return 0;
  return (u.input * p[0] + u.output * p[1] + u.cacheRead * p[2] + u.cacheWrite * p[3]) / 1e6;
}
