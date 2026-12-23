CREATE TABLE IF NOT EXISTS qqq_market_snapshots (
  symbol TEXT PRIMARY KEY,
  last_date TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
