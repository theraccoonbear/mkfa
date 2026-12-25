-- The first released schema as entry 0 of MIGRATIONS made it. Never changes.
CREATE TABLE recording (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE UNIQUE INDEX one_unfinished_recording ON recording (ended_at IS NULL) WHERE ended_at IS NULL;
CREATE TABLE segment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recording_id INTEGER NOT NULL REFERENCES recording (id) ON DELETE CASCADE,
  cause TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX segment_by_recording ON segment (recording_id);
CREATE TABLE fix (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  segment_id INTEGER NOT NULL REFERENCES segment (id) ON DELETE CASCADE,
  time INTEGER NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  accuracy REAL,
  altitude REAL,
  altitude_accuracy REAL,
  speed REAL,
  speed_accuracy REAL
);
CREATE INDEX fix_by_segment ON fix (segment_id);
PRAGMA user_version = 1;
