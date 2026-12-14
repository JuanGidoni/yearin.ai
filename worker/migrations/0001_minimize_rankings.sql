-- One-time upgrade from the original results/parts layout, with or without rates.
-- Keep the FK on the new child table. Drop the old child before the old parent.
ALTER TABLE parts RENAME TO previous_parts;
ALTER TABLE results RENAME TO previous_results;

-- Ranking data is separate from public pages. The only credential stored is
-- an annual HMAC. Never use session history to authorize updates or deletion.
CREATE TABLE IF NOT EXISTS results (
  rid INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE CHECK(length(id) = 64 AND id NOT GLOB '*[^a-f0-9]*'),
  year INTEGER NOT NULL CHECK(year BETWEEN 2024 AND 2100),
  country TEXT CHECK(country GLOB '[A-Z][A-Z]'),
  tokens INTEGER NOT NULL CHECK(tokens BETWEEN 0 AND 10000000000000),
  cost REAL NOT NULL CHECK(cost BETWEEN 0 AND 10000000),
  prompts INTEGER NOT NULL CHECK(prompts BETWEEN 0 AND 10000000),
  active_days INTEGER NOT NULL CHECK(active_days BETWEEN 0 AND 366),
  streak INTEGER NOT NULL CHECK(streak BETWEEN 0 AND 366),
  lines INTEGER NOT NULL CHECK(lines BETWEEN 0 AND 10000000000),
  archetype TEXT CHECK(archetype IN ('whale','polite','owl','bird','streak','marathon','poly','weekend','boss','delegator','spicy','vibe'))
) STRICT;
-- The global charts only use agent totals.
CREATE TABLE IF NOT EXISTS parts (
  rid INTEGER NOT NULL REFERENCES results (rid) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(name IN ('claude','codex','antigravity','gemini','opencode','copilot','cursor','junie','grok','amp','droid','qwen','kimi','pi','goose','cline','roo','kilo','kilo-ext','openclaw')),
  value INTEGER NOT NULL CHECK(value BETWEEN 0 AND 10000000000000),
  PRIMARY KEY (rid, name)
) STRICT, WITHOUT ROWID;

INSERT INTO results (rid, id, year, country, tokens, cost, prompts, active_days, streak, lines, archetype)
SELECT rid, id, year, country, tokens, cost, prompts, active_days, streak, lines, archetype FROM previous_results;
INSERT INTO parts (rid, name, value)
SELECT rid, name, CAST(round(value) AS INTEGER) FROM previous_parts WHERE kind = 1;

DROP TABLE previous_parts;
DROP TABLE previous_results;
CREATE INDEX IF NOT EXISTS results_tokens ON results (year, tokens);
CREATE INDEX IF NOT EXISTS results_cost ON results (year, cost);
CREATE INDEX IF NOT EXISTS results_prompts ON results (year, prompts);
CREATE INDEX IF NOT EXISTS results_days ON results (year, active_days);
CREATE INDEX IF NOT EXISTS results_streak ON results (year, streak);
CREATE INDEX IF NOT EXISTS results_lines ON results (year, lines);
CREATE INDEX IF NOT EXISTS results_archetype ON results (year, archetype);
CREATE INDEX IF NOT EXISTS results_country_tokens ON results (year, country, tokens);

-- Public recaps are independent from comparison entries. Only the CLI has the edit key.
CREATE TABLE IF NOT EXISTS recaps (
  uuid TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL,
  stats TEXT NOT NULL CHECK(json_valid(stats) AND length(CAST(stats AS BLOB)) <= 65536)
) STRICT, WITHOUT ROWID;
