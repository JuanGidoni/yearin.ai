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
CREATE INDEX IF NOT EXISTS results_tokens ON results (year, tokens);
CREATE INDEX IF NOT EXISTS results_cost ON results (year, cost);
CREATE INDEX IF NOT EXISTS results_prompts ON results (year, prompts);
CREATE INDEX IF NOT EXISTS results_days ON results (year, active_days);
CREATE INDEX IF NOT EXISTS results_streak ON results (year, streak);
CREATE INDEX IF NOT EXISTS results_lines ON results (year, lines);
CREATE INDEX IF NOT EXISTS results_archetype ON results (year, archetype);
CREATE INDEX IF NOT EXISTS results_country_tokens ON results (year, country, tokens);

-- The global charts only use agent totals.
CREATE TABLE IF NOT EXISTS parts (
  rid INTEGER NOT NULL REFERENCES results (rid) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(name IN ('claude','codex','antigravity','gemini','opencode','copilot','cursor','junie','grok','amp','droid','qwen','kimi','pi','goose','cline','roo','kilo','kilo-ext','openclaw')),
  value INTEGER NOT NULL CHECK(value BETWEEN 0 AND 10000000000000),
  PRIMARY KEY (rid, name)
) STRICT, WITHOUT ROWID;

-- Public recaps are independent from comparison entries. Only the CLI has the edit key.
CREATE TABLE IF NOT EXISTS recaps (
  uuid TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL,
  stats TEXT NOT NULL CHECK(json_valid(stats) AND length(CAST(stats AS BLOB)) <= 65536)
) STRICT, WITHOUT ROWID;

-- No text, dates, time series or local session identifiers. NULL means not shared.
CREATE TABLE IF NOT EXISTS extras (
  rid INTEGER PRIMARY KEY REFERENCES results(rid) ON DELETE CASCADE,
  agents INTEGER NOT NULL CHECK(agents BETWEEN 0 AND 20),
  delegators REAL CHECK(delegators BETWEEN 0 AND 1e11),
  night REAL CHECK(night BETWEEN 0 AND 100),
  early REAL CHECK(early BETWEEN 0 AND 100),
  weekend REAL CHECK(weekend BETWEEN 0 AND 100),
  rage REAL CHECK(rage BETWEEN 0 AND 100),
  polite REAL CHECK(polite BETWEEN 0 AND 100),
  sorry REAL CHECK(sorry BETWEEN 0 AND 100),
  stops REAL CHECK(stops BETWEEN 0 AND 10000),
  marathon INTEGER CHECK(marathon BETWEEN 0 AND 527040),
  again REAL CHECK(again BETWEEN 0 AND 100)
) STRICT;
INSERT OR IGNORE INTO extras(rid,agents)
  SELECT r.rid, count(p.name) FROM results r LEFT JOIN parts p USING(rid) GROUP BY r.rid;

CREATE TABLE IF NOT EXISTS ranking_links (
  rid INTEGER PRIMARY KEY REFERENCES results(rid) ON DELETE CASCADE,
  uuid TEXT NOT NULL UNIQUE REFERENCES recaps(uuid) ON DELETE CASCADE
) STRICT;
