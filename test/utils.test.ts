import { test, expect } from "bun:test";
import { commandsOf, diffLines, patchLines, toolFamily } from "../src/cli/collector.ts";
import { prettyModel, compact } from "../src/shared/format.ts";
import { priceOf, normModel } from "../src/cli/prices.ts";

test("commandsOf ignores heredocs, quoted code and env assignments", () => {
  expect(commandsOf(`cd x && FOO=1 git status; python3 - <<'EOF'\nconst a = 1\nEOF\nnpx vitest run | head`)).toEqual(["git", "python3", "npx vitest"]);
  expect(commandsOf(`node -e "let x = 1; console.log(x)"`)).toEqual(["node"]);
});

test("diffLines and patchLines", () => {
  expect(diffLines("a\nb\nc", "a\nB\nc\nd")).toEqual([2, 1]);
  expect(patchLines("*** Begin Patch\n*** Add File: a.rs\n+x\n+y\n*** Update File: b.rs\n-z\n*** End Patch")).toEqual([2, 1, ["a.rs", "b.rs"]]);
});

test("tool families", () => {
  expect(toolFamily("Bash")).toBe("Shell");
  expect(toolFamily("apply_patch")).toBe("Edit");
  expect(toolFamily("mcp__github__list")).toBe("MCP");
  expect(toolFamily("report_intent")).toBe("");
});

test("model names and prices", () => {
  expect(prettyModel("claude-opus-4-5-20251101")).toBe("Opus 4.5");
  expect(prettyModel("claude-opus-4.6")).toBe("Opus 4.6");
  expect(prettyModel("gpt-5.5")).toBe("GPT-5.5");
  expect(prettyModel("gemini-3-pro-preview")).toBe("Gemini 3 Pro");
  expect(normModel("us.anthropic.claude-sonnet-4-5-20250929-v1:0")).toBe("claude-sonnet-4-5");
  expect(priceOf("claude-sonnet-4-5")?.[0]).toBeGreaterThan(0);
  expect(priceOf("gpt-99-unknown-model")).not.toBeNull(); // family fallback
  expect(priceOf("totally-unknown")).toBeNull();
});

test("compact numbers", () => {
  expect(compact(22_481_841_171)).toBe("22.5B");
  expect(compact(9_999)).toBe("9,999");
  expect(compact(123_456)).toBe("123K");
});
