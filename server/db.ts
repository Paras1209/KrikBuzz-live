import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import {
  DEMO_MATCH_ID,
  MAX_OVERS_PER_INNINGS,
  TEAM_A_NAME,
  TEAM_B_NAME,
} from '../src/shared/constants';
import type { ServerConfig } from './config';

export interface SimCreaseState {
  strikerIdx: number;
  nonStrikerIdx: number;
  nextBatterIdx: number;
}

export interface DbContext {
  db: DatabaseSync;
  runInTransaction<T>(fn: () => T): T;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function initDatabase(config: ServerConfig): DbContext {
  const db = new DatabaseSync(config.dbPath);

  // WAL mode improves concurrent read/write throughput for replay + live feed.
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name          TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
      password_hash TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
      created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS matches (
      id                TEXT PRIMARY KEY,
      title             TEXT NOT NULL,
      team_a            TEXT NOT NULL,
      team_b            TEXT NOT NULL,
      overs_per_innings INTEGER NOT NULL CHECK (overs_per_innings BETWEEN 1 AND ${MAX_OVERS_PER_INNINGS}),
      cycle             INTEGER NOT NULL DEFAULT 1,
      last_seq          INTEGER NOT NULL DEFAULT 0,
      sim_state         TEXT NOT NULL DEFAULT '{"strikerIdx":0,"nonStrikerIdx":1,"nextBatterIdx":2}',
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS balls (
      match_id            TEXT NOT NULL REFERENCES matches(id),
      seq                 INTEGER NOT NULL,
      cycle               INTEGER NOT NULL,
      innings             INTEGER NOT NULL CHECK (innings IN (1, 2)),
      over_num            INTEGER NOT NULL CHECK (over_num >= 0),
      ball_in_over        INTEGER NOT NULL CHECK (ball_in_over >= 0),
      legal               INTEGER NOT NULL CHECK (legal IN (0, 1)),
      batter              TEXT NOT NULL,
      bowler              TEXT NOT NULL,
      runs_bat            INTEGER NOT NULL CHECK (runs_bat BETWEEN 0 AND 6),
      extra_type          TEXT CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye')),
      extra_runs          INTEGER NOT NULL DEFAULT 0 CHECK (extra_runs >= 0),
      wicket_kind         TEXT CHECK (wicket_kind IN ('bowled', 'caught', 'lbw', 'run_out', 'stumped')),
      player_out          TEXT,
      total_runs          INTEGER NOT NULL,
      innings_runs        INTEGER NOT NULL,
      innings_wickets     INTEGER NOT NULL,
      innings_legal_balls INTEGER NOT NULL,
      innings_complete    INTEGER NOT NULL DEFAULT 0 CHECK (innings_complete IN (0, 1)),
      match_complete      INTEGER NOT NULL DEFAULT 0 CHECK (match_complete IN (0, 1)),
      target              INTEGER,
      commentary          TEXT,
      commentary_source   TEXT CHECK (commentary_source IN ('llm', 'template')),
      ts                  INTEGER NOT NULL,
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (match_id, seq)
    );
    CREATE INDEX IF NOT EXISTS balls_over_idx ON balls (match_id, cycle, innings, over_num);

    CREATE TABLE IF NOT EXISTS predictions (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id),
      match_id    TEXT NOT NULL REFERENCES matches(id),
      cycle       INTEGER NOT NULL,
      innings     INTEGER NOT NULL CHECK (innings IN (1, 2)),
      over_num    INTEGER NOT NULL CHECK (over_num >= 0),
      bucket      TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
      points      INTEGER,
      actual_runs INTEGER,
      scored_at   TEXT,
      created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      CONSTRAINT predictions_one_per_over UNIQUE (user_id, match_id, cycle, innings, over_num)
    );
    CREATE INDEX IF NOT EXISTS predictions_unscored_idx
      ON predictions (match_id, cycle, innings, over_num) WHERE scored_at IS NULL;
    CREATE INDEX IF NOT EXISTS predictions_leaderboard_idx
      ON predictions (match_id, user_id) WHERE scored_at IS NOT NULL;

    CREATE TABLE IF NOT EXISTS chat_messages (
      id         TEXT PRIMARY KEY,
      match_id   TEXT NOT NULL REFERENCES matches(id),
      user_id    TEXT NOT NULL REFERENCES users(id),
      text       TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 280),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS chat_match_time_idx ON chat_messages (match_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id         TEXT PRIMARY KEY,
      match_id   TEXT NOT NULL REFERENCES matches(id),
      cycle      INTEGER NOT NULL,
      innings    INTEGER NOT NULL CHECK (innings IN (1, 2)),
      highlights TEXT NOT NULL,
      source     TEXT NOT NULL CHECK (source IN ('llm', 'template')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (match_id, cycle, innings)
    );
  `);

  // Migrate existing SQLite tables created with older hardcoded CHECK bounds (ballsPerOver=6, overs=20).
  const matchesTableSql = (
    db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'matches'`)
      .get() as { sql: string } | undefined
  )?.sql;
  if (matchesTableSql && /BETWEEN\s+1\s+AND\s+20/i.test(matchesTableSql)) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE matches_migrated (
          id                TEXT PRIMARY KEY,
          title             TEXT NOT NULL,
          team_a            TEXT NOT NULL,
          team_b            TEXT NOT NULL,
          overs_per_innings INTEGER NOT NULL CHECK (overs_per_innings BETWEEN 1 AND ${MAX_OVERS_PER_INNINGS}),
          cycle             INTEGER NOT NULL DEFAULT 1,
          last_seq          INTEGER NOT NULL DEFAULT 0,
          sim_state         TEXT NOT NULL DEFAULT '{"strikerIdx":0,"nonStrikerIdx":1,"nextBatterIdx":2}',
          created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        INSERT INTO matches_migrated SELECT * FROM matches;
        DROP TABLE matches;
        ALTER TABLE matches_migrated RENAME TO matches;
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const ballsTableSql = (
    db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'balls'`)
      .get() as { sql: string } | undefined
  )?.sql;
  if (ballsTableSql && /ball_in_over[\s\S]*BETWEEN\s+0\s+AND\s+6/i.test(ballsTableSql)) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE balls_migrated (
          match_id            TEXT NOT NULL REFERENCES matches(id),
          seq                 INTEGER NOT NULL,
          cycle               INTEGER NOT NULL,
          innings             INTEGER NOT NULL CHECK (innings IN (1, 2)),
          over_num            INTEGER NOT NULL CHECK (over_num >= 0),
          ball_in_over        INTEGER NOT NULL CHECK (ball_in_over >= 0),
          legal               INTEGER NOT NULL CHECK (legal IN (0, 1)),
          batter              TEXT NOT NULL,
          bowler              TEXT NOT NULL,
          runs_bat            INTEGER NOT NULL CHECK (runs_bat BETWEEN 0 AND 6),
          extra_type          TEXT CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye')),
          extra_runs          INTEGER NOT NULL DEFAULT 0 CHECK (extra_runs >= 0),
          wicket_kind         TEXT CHECK (wicket_kind IN ('bowled', 'caught', 'lbw', 'run_out', 'stumped')),
          player_out          TEXT,
          total_runs          INTEGER NOT NULL,
          innings_runs        INTEGER NOT NULL,
          innings_wickets     INTEGER NOT NULL,
          innings_legal_balls INTEGER NOT NULL,
          innings_complete    INTEGER NOT NULL DEFAULT 0 CHECK (innings_complete IN (0, 1)),
          match_complete      INTEGER NOT NULL DEFAULT 0 CHECK (match_complete IN (0, 1)),
          target              INTEGER,
          commentary          TEXT,
          commentary_source   TEXT CHECK (commentary_source IN ('llm', 'template')),
          ts                  INTEGER NOT NULL,
          created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          PRIMARY KEY (match_id, seq)
        );
        INSERT INTO balls_migrated SELECT * FROM balls;
        DROP TABLE balls;
        ALTER TABLE balls_migrated RENAME TO balls;
        CREATE INDEX IF NOT EXISTS balls_over_idx ON balls (match_id, cycle, innings, over_num);
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // Idempotent seed for demo match (A-16).
  const initialSimState = JSON.stringify({
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
  } satisfies SimCreaseState);

  db.prepare(
    `INSERT OR IGNORE INTO matches (id, title, team_a, team_b, overs_per_innings, cycle, last_seq, sim_state)
     VALUES (?, ?, ?, ?, ?, 1, 0, ?)`
  ).run(
    DEMO_MATCH_ID,
    `${TEAM_A_NAME} vs ${TEAM_B_NAME} (Demo)`,
    TEAM_A_NAME,
    TEAM_B_NAME,
    config.simOversPerInnings,
    initialSimState
  );

  // Sync overs_per_innings if configured differently while keeping existing balls untouched
  db.prepare(`UPDATE matches SET overs_per_innings = ? WHERE id = ?`).run(
    config.simOversPerInnings,
    DEMO_MATCH_ID
  );

  // Idempotent admin seed strictly from environment variables (INV-12, A-07).
  if (config.adminEmail && config.adminPassword) {
    const existing = db
      .prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE')
      .get(config.adminEmail) as { id: string } | undefined;
    if (!existing) {
      db.prepare(
        `INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, 'admin')`
      ).run(
        crypto.randomUUID(),
        config.adminEmail,
        'Match Admin',
        hashPassword(config.adminPassword)
      );
    } else {
      db.prepare(`UPDATE users SET role = 'admin', password_hash = ? WHERE id = ?`).run(
        hashPassword(config.adminPassword),
        existing.id
      );
    }
  }

  let txDepth = 0;

  function runInTransaction<T>(fn: () => T): T {
    if (txDepth > 0) {
      return fn();
    }
    txDepth += 1;
    db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      db.exec('COMMIT;');
      return result;
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      txDepth -= 1;
    }
  }

  return { db, runInTransaction };
}
