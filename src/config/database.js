const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../../data/commute.db');

let db;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initDatabase() {
  const database = getDb();

  database.exec(`
    CREATE TABLE IF NOT EXISTS saved_routes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     TEXT NOT NULL DEFAULT 'default_user',
      name        TEXT NOT NULL,
      origin_lat  REAL NOT NULL,
      origin_lng  REAL NOT NULL,
      origin_name TEXT,
      dest_lat    REAL NOT NULL,
      dest_lng    REAL NOT NULL,
      dest_name   TEXT,
      is_default  INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS commute_logs (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      route_id            INTEGER REFERENCES saved_routes(id),
      user_id             TEXT NOT NULL DEFAULT 'default_user',
      departure_time      TEXT NOT NULL,
      arrival_time        TEXT NOT NULL,
      actual_duration_sec INTEGER NOT NULL,
      google_eta_sec      INTEGER NOT NULL,
      our_eta_sec         INTEGER NOT NULL,
      day_of_week         INTEGER NOT NULL,
      hour_of_day         INTEGER NOT NULL,
      weather_condition   TEXT DEFAULT 'clear',
      route_taken         TEXT,
      created_at          TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alert_configs (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      route_id        INTEGER REFERENCES saved_routes(id),
      user_id         TEXT NOT NULL DEFAULT 'default_user',
      target_arrival  TEXT NOT NULL,
      active_days     TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
      buffer_minutes  INTEGER DEFAULT 10,
      is_active       INTEGER DEFAULT 1,
      last_fired_date TEXT,
      created_at      TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pending_notifications (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     TEXT NOT NULL DEFAULT 'default_user',
      route_id    INTEGER REFERENCES saved_routes(id),
      message     TEXT NOT NULL,
      eta_sec     INTEGER,
      fire_at     TEXT NOT NULL,
      is_read     INTEGER DEFAULT 0,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS emergency_contacts (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      TEXT NOT NULL DEFAULT 'default_user',
      name         TEXT NOT NULL,
      phone        TEXT NOT NULL,
      relationship TEXT,
      created_at   TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS emergency_contact_devices (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_id       INTEGER NOT NULL REFERENCES emergency_contacts(id) ON DELETE CASCADE,
      user_id          TEXT NOT NULL DEFAULT 'default_user',
      device_token     TEXT NOT NULL,
      device_label     TEXT,
      platform         TEXT DEFAULT 'android',
      last_seen_at     TEXT DEFAULT (datetime('now')),
      created_at       TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_commute_route_day_hour
      ON commute_logs(route_id, day_of_week, hour_of_day);

    CREATE INDEX IF NOT EXISTS idx_pending_notifications_user
      ON pending_notifications(user_id, is_read);

    CREATE INDEX IF NOT EXISTS idx_emergency_contacts_user
      ON emergency_contacts(user_id);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_emergency_contact_device_unique
      ON emergency_contact_devices(contact_id, device_token);
  `);

  return database;
}

// Query helpers
function all(sql, params = []) {
  return getDb().prepare(sql).all(params);
}

function get(sql, params = []) {
  return getDb().prepare(sql).get(params);
}

function run(sql, params = []) {
  return getDb().prepare(sql).run(params);
}

module.exports = { getDb, initDatabase, all, get, run };
