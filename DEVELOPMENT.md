# Development

```sh
bun install
bun run build      # CLI (dist/) and landing (site/dist/)
bun run dev:site   # landing at http://localhost:4173
bun run dev:web    # the recap page the CLI opens, with your history, at http://localhost:4174
                   # --demo, --stats <file> (from --out), --year; in the browser ?data=mine|demo|ranked|empty
bun test
node dist/cli.js   # run the built CLI
```

## Database setup

Use the database ID from `cloudflare.config.ts`. For local development add `--local` to each `cf d1 raw` command, run `cf dev` with a local `SALT` and set `YEARIN_AI_API_URL` to that server. Configure the Worker’s `SALT` secret separately before deploying.

- For an empty database run `cf d1 raw <DATABASE_ID> --sql="$(cat worker/schema.sql)"`.
- For the old schema with `results.anchor` and `parts.kind`, back up the database and pause writes before upgrading. Run `cf d1 raw <DATABASE_ID> --sql="$(cat worker/migrations/0001_minimize_rankings.sql)"` once. It preserves keyed rankings, agent totals and existing recaps. It drops history hashes, extra activity fields, model, language and tool breakdowns from ranking storage.
- For existing databases with the minimized tables, run `cf d1 raw <DATABASE_ID> --sql="$(cat worker/migrations/0002_rankings.sql)"` to add scores and voluntary links. This also applies after upgrading with 0001.
- Check `PRAGMA foreign_key_check` and the table counts before switching to the new Worker. Reapplying `schema.sql` alone does not migrate existing tables.

Generate the pixel glyphs with `python3 scripts/card-font.py` if the font changes.

## Release

```sh
npm publish        # builds and tests first
bun run deploy     # landing + API (Cloudflare Worker)
```
