# [yearin.ai](https://yearin.ai)

**Your year in AI.** Stats and a shareable video from your coding agents' history.

```sh
npx yearin.ai
```

Requires Node.js 24+. It reads the logs your agents already keep on disk, prints a summary and opens a local page with your stats and a 9:16 video (MP4 or image).

## Privacy

- Everything is read and rendered on your machine.
- Comparing with others is optional. If you say yes, only anonymous, rounded totals are sent ([`src/cli/share.ts`](src/cli/share.ts), press `d` at the question to see them).
- Prompts, code, commands, file names and projects never leave your machine.

## Public recap

Choose **Publish** after the CLI prints your summary to get a link like `https://yearin.ai/r/<uuid>`. Anyone with the link can see the public video, title, totals, activity calendar, hourly and weekday patterns, agents, tool categories and languages. The link preview is a personalized 1200×630 PNG. Publishing is separate from rankings and defaults to private.

Publish again to update the same URL. Keep the edit key in `~/.config/yearin.ai/recap-<year>-<site hash>.json` to update or remove the page. With `--json --publish`, the result includes `publicUrl`. The rest of the JSON contains private data.

## Options

| Flag | |
| --- | --- |
| `-y, --year <yyyy>` | another year |
| `--yes` | skip the questions |
| `--share` | participate in anonymous rankings |
| `--no-share` | keep everything local, including the recap |
| `--publish` / `--no-publish` | publish a public recap or skip the publication question |
| `--unpublish -y 2026` | delete the public page and image for 2026 |
| `--forget` | delete the anonymous ranking entry and stop comparison |
| `--json` | print the stats as JSON |
| `-o, --out <file>` | save the stats JSON |
| `--no-open` | don't open the browser |
| `--no-cache` | re-read every log |
| `-p, --port <n>` | local port (default 2026) |

## Supported agents

Claude Code, Codex, Grok Build (Cursor), Copilot CLI, Gemini CLI, Qwen Code, OpenCode, Kilo, Amp, Droid, Kimi Code, Pi, OpenClaw, Goose, Cline and Roo Code.

> **Claude Code deletes transcripts after 30 days.** To keep the whole year, raise `cleanupPeriodDays` in `~/.claude/settings.json`.

## Development

```sh
bun install
bun run build      # CLI (dist/) and landing (site/dist/)
bun run dev:site   # landing at http://localhost:4173
bun run dev:web    # the recap page the CLI opens, with your history, at http://localhost:4174
                   # --demo, --stats <file> (from --out), --year; in the browser ?data=mine|demo|ranked|empty
bun test
node dist/cli.js   # run the built CLI
```

Before deploying the Worker, apply the idempotent `worker/schema.sql` with `cf d1 raw <DATABASE_ID> --sql="$(cat worker/schema.sql)"` and configure the Worker’s `SALT` secret. For development, add `--local` to the database command, run `cf dev` with a local `SALT`, and point `YEARIN_AI_API_URL` at that server. Generate the pixel glyphs with `python3 scripts/card-font.py` if the font changes.

## Release

```sh
npm publish        # builds and tests first
bun run deploy     # landing + API (Cloudflare Worker)
```

## License

MIT. Fonts: Geist by Vercel (OFL). Brand marks: LobeHub Icons (MIT).
