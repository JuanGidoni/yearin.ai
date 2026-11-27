# vibed

Your year with AI coding agents, vibed.

```sh
npx vibed
```

One command reads the history your coding agents already keep on disk, prints a summary in the terminal and opens a local page with your stats and a 9:16 video that you can download as MP4 or save as an image. Pick the soundtrack (8-bit, Neon or none), add your handle and choose whether the API value and your top project show up.

Everything runs on your machine: no network calls, no account. The page is served on `localhost` and your browser encodes the video with WebCodecs. Requires Node 18+ (Node 22.5+ to also read agents that store their history in SQLite: OpenCode, Kilo, Goose, Cursor).

## Options

| Flag | |
| --- | --- |
| `--year, -y <yyyy>` | another year (default: this one; in early January, last year) |
| `--json` | print the stats as JSON and exit |
| `--out, -o <file>` | also save the stats JSON |
| `--no-open` | don't open the browser |
| `--no-cache` | re-read every log (by default files unchanged since the last run are skipped) |
| `--port, -p <n>` | local port (default 2026) |

`VIBED_HOME=/path` reads another home folder (a backup of another machine, or the tests).

## Agents

| Agent | Where vibed looks |
| --- | --- |
| Claude Code | `~/.claude/projects/**/*.jsonl`, `~/.claude/history.jsonl`, `~/.claude/stats-cache.json` (also `$CLAUDE_CONFIG_DIR`, `~/.config/claude`) |
| Codex | `$CODEX_HOME/sessions/**/rollout-*.jsonl`, `archived_sessions`, `history.jsonl` |
| Gemini CLI · Qwen Code | `~/.gemini/tmp/*/chats/*`, `~/.qwen/{tmp,projects}/*/chats/*` |
| OpenCode · Kilo CLI | `~/.local/share/opencode/opencode.db` or `storage/`, `~/.local/share/kilo/kilo.db` |
| Copilot CLI | `~/.copilot/session-state/**` |
| Cursor | editor `state.vscdb` (chat bubbles) and `~/.cursor/ai-tracking/ai-code-tracking.db` |
| Amp | `~/.local/share/amp/threads/T-*.json` |
| Droid | `~/.factory/sessions/**` |
| Kimi Code | `~/.kimi/sessions`, `~/.kimi-code/sessions` (`wire.jsonl`) |
| Pi · OpenClaw | `~/.pi/agent/sessions`, `~/.openclaw` |
| Goose | `sessions.db` |
| Cline · Roo Code · Kilo Code | VS Code-family `globalStorage/*/tasks/*/ui_messages.json`, `~/.cline/data/tasks` |

SQLite stores need Node 22.5+ (`node:sqlite`); on older Node those agents are skipped.

**Claude Code deletes transcripts after 30 days** by default. vibed fills the older months from `history.jsonl` (every prompt) and `stats-cache.json` (what `/stats` computed). To keep everything for next year's recap, raise `cleanupPeriodDays` in `~/.claude/settings.json`.

## What it measures

Tokens (input, output, cache reads and writes), cost at public API list prices (LiteLLM's table, embedded at build time; subscriptions bill differently), prompts, sessions and active time (gaps over 30 minutes are breaks), active days and streaks, hour and weekday rhythm, agents, models, projects, tools, shell commands, languages, lines added and removed, slash commands, and a few habits counted in several languages (please/thanks, sorry, swearing, "why", stopping the agent mid-answer, "you're absolutely right"). An archetype is picked from the strongest habit by fixed rules. No AI is involved anywhere.

## Performance

Measured on an M-series Mac with 3.4 GB of agent history (1,090 files):

- **CLI, first run**: about 0.5 s end to end, ~330 MB peak memory. Logs are streamed through a reusable 1 MB buffer per worker thread (8 threads, one task per file, small V8 young generation) and lines are classified by their first bytes, so tool outputs, file dumps and thinking blocks (most of the bytes) are never decoded or parsed.
- **CLI, next runs**: about 0.16 s and ~135 MB. Agent logs only grow, so each file's result is cached by size and mtime (`~/.cache/vibed/<year>.json`, ~2 MB of counts plus your most repeated short prompts) and only new or changed files are read. `--no-cache` skips it.
- **Video**: frames cost ~0.2 ms to draw; MP4 export goes straight to WebCodecs with a few frames in flight: ~3 s for the 39 s 1080×1920 video (≈12× real time), ~10 MB. The soundtrack is synthesized once per scene layout (shared filters per instrument) and cached.
- **Page**: ~75 KB of JS and CSS plus 60 KB of subset fonts; the encoder (mediabunny) only loads when you export.

## Development

```sh
bun install
bun run build        # dist/ (npm package) + site/dist/ (landing)
bun run dev:site     # landing at http://localhost:4173, rebuilds and reloads on save
bun test
node dist/cli.js     # run the built CLI
bun run prices       # refresh the embedded model prices before a release
bun run logos        # regenerate the brand marks (LobeHub Icons, MIT)
```

- `src/cli/`: the CLI (Node ≥ 18.17, bundled to one file). Log files are parsed in worker threads; providers live in `src/cli/providers/`.
- `src/video/`: the video. `render.ts` draws any frame from `(stats, options, time)` on a 1080×1920 canvas, `music.ts` synthesizes the soundtrack with Web Audio, `export.ts` encodes MP4 with WebCodecs + mediabunny (loaded only when exporting).
- `src/web/`: the local page the CLI serves. `site/`: the landing page (static, deploy `site/dist/` anywhere).

Versions follow the year (`2026.x.y`), so `npx vibed@2026` always runs this year's edition.

## Publishing

```sh
npm login
npm publish            # prepublishOnly builds and runs the tests
```

The landing page is static: `SITE_URL=https://your.domain bun run build:site` writes `site/dist/` (absolute social-card URLs, `robots.txt`, `sitemap.xml`). `bunx wrangler deploy` publishes it on Cloudflare with `wrangler.jsonc`; any static host works. `python3 scripts/og.py` regenerates the social card.

Fonts: Geist Sans and Geist Pixel by Vercel, SIL Open Font License (`src/web/fonts/OFL.txt`). Brand marks: LobeHub Icons (MIT); logos belong to their owners.
