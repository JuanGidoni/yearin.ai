// Names allowed to leave the machine when sharing. Anything else is reported as "other" (models) or dropped,
// so a company's internal model, a custom MCP tool or an unusual name can never identify anyone.
export const AGENT_IDS = ["claude", "codex", "gemini", "qwen", "opencode", "kilo", "kilo-ext", "copilot", "cursor", "amp", "droid", "kimi", "pi", "goose", "cline", "roo", "openclaw"];
export const TOOL_FAMILIES = ["Shell", "Read", "Edit", "Write", "Search", "Web", "MCP", "Subagents", "Plan", "Skills"];
export const LANGUAGES = [
  "TypeScript", "JavaScript", "Python", "Rust", "Go", "Java", "Kotlin", "Swift", "Objective-C", "C", "C++", "C#", "F#", "Ruby", "PHP", "Lua", "Dart",
  "Scala", "Elixir", "Erlang", "Haskell", "Clojure", "Zig", "Nim", "Julia", "R", "SQL", "Shell", "PowerShell", "HTML", "CSS", "Vue", "Svelte", "Astro",
  "Markdown", "JSON", "YAML", "TOML", "XML", "GraphQL", "Protobuf", "Solidity", "Terraform", "GLSL", "WGSL", "Metal", "Prisma", "GDScript", "LaTeX",
  "OCaml", "Elm", "Gleam", "V", "Docker", "Make",
];
export const ARCHETYPE_IDS = ["whale", "polite", "owl", "bird", "streak", "marathon", "poly", "weekend", "boss", "delegator", "spicy", "vibe"];
/** public model families from the big providers: everything else becomes "other" */
export const MODEL_RX = /^(claude|gpt|chatgpt|o[1-9]|codex|gemini|gemma|grok|kimi|moonshot|glm|qwen|qwq|deepseek|minimax|mistral|codestral|devstral|magistral|llama|nova|command|phi|sonar|ring|ling|kat)[\w.\-]{0,40}$/;
