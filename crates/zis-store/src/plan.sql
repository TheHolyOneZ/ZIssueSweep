CREATE TABLE plans(
  item_id INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  day TEXT,
  hide INTEGER NOT NULL DEFAULT 0,
  rank REAL,
  remind_at INTEGER,
  reminded INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE INDEX plans_day ON plans(day) WHERE day IS NOT NULL;
CREATE INDEX plans_remind ON plans(remind_at) WHERE remind_at IS NOT NULL AND reminded = 0;

CREATE TABLE plan_recipes(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  spec TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
