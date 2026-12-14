-- Anonymous yearly totals from yearin.ai users who chose to share. One row per person and year.
-- Nothing here identifies anyone: `id` and `anchor` are HMACs (with a secret) of hashes the CLI computed from a
-- random install id and from immutable early history. No IP, user agent or exact time is stored; the country
-- (two letters, from Cloudflare) is kept for country rankings, which only open once a country has enough people.
CREATE TABLE IF NOT EXISTS results (
  rid INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  anchor TEXT,
  year INTEGER NOT NULL,
  day TEXT NOT NULL,              -- last update, day only
  version TEXT,
  country TEXT,                   -- ISO 3166 alpha-2 from the connection, never the IP
  tokens INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  prompts INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  active_days INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  lines INTEGER NOT NULL DEFAULT 0,
  hours INTEGER NOT NULL DEFAULT 0,
  peak_hour INTEGER,
  avg_session INTEGER NOT NULL DEFAULT 0,
  cache_share INTEGER NOT NULL DEFAULT 0,
  archetype TEXT,
  hour_shares TEXT,               -- JSON [24] percentages
  weekday_shares TEXT,            -- JSON [7] percentages
  month_shares TEXT               -- JSON [12] percentages
) STRICT;
CREATE INDEX IF NOT EXISTS results_anchor ON results (anchor, year) WHERE anchor IS NOT NULL;
CREATE INDEX IF NOT EXISTS results_tokens ON results (year, tokens);
CREATE INDEX IF NOT EXISTS results_cost ON results (year, cost);
CREATE INDEX IF NOT EXISTS results_prompts ON results (year, prompts);
CREATE INDEX IF NOT EXISTS results_days ON results (year, active_days);
CREATE INDEX IF NOT EXISTS results_streak ON results (year, streak);
CREATE INDEX IF NOT EXISTS results_lines ON results (year, lines);
CREATE INDEX IF NOT EXISTS results_archetype ON results (year, archetype);
CREATE INDEX IF NOT EXISTS results_country_tokens ON results (year, country, tokens);

-- What each person used, for global rankings: kind 1 agent (tokens), 2 model (tokens), 3 tool (share %), 4 language (share %)
CREATE TABLE IF NOT EXISTS parts (
  rid INTEGER NOT NULL REFERENCES results (rid) ON DELETE CASCADE,
  kind INTEGER NOT NULL,
  name TEXT NOT NULL,
  value REAL NOT NULL,
  PRIMARY KEY (rid, kind, name)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS parts_kind_name ON parts (kind, name);

-- Public recaps are independent from comparison entries. Only the CLI has the edit key.
CREATE TABLE IF NOT EXISTS recaps (
  uuid TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL,
  stats TEXT NOT NULL
) STRICT, WITHOUT ROWID;
