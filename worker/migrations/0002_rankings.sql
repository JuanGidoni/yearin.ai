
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
