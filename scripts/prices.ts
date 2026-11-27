// Builds src/cli/prices.json from LiteLLM's public price list: [input, output, cacheRead, cacheWrite] in USD per 1M tokens.
// Run with `bun run prices` before a release so new models get priced.
import { normModel } from "../src/cli/prices.ts";

const URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const raw: Record<string, any> = await (await fetch(URL)).json();
const out: Record<string, [number, number, number, number]> = {};
const M = 1e6;
const r = (n: number) => Math.round(n * 1e4) / 1e4;
for (const [key, v] of Object.entries(raw)) {
  if (!v || typeof v.input_cost_per_token !== "number" || typeof v.output_cost_per_token !== "number") continue;
  if (v.mode && v.mode !== "chat" && v.mode !== "responses") continue;
  const k = normModel(key);
  if (!k || out[k]) continue;
  const input = v.input_cost_per_token * M;
  out[k] = [r(input), r(v.output_cost_per_token * M), r((v.cache_read_input_token_cost ?? input / 10 / M) * M), r((v.cache_creation_input_token_cost ?? input * 1.25 / M) * M)];
}
await Bun.write(new globalThis.URL("../src/cli/prices.json", import.meta.url), JSON.stringify(out));
console.log(`${Object.keys(out).length} models priced`);
