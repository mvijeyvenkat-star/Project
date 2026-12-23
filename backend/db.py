"""
SQLite database connection, schema bootstrap, and app settings helpers
matching Sortiify's exact table layout (`data/sortiify.db`, WAL mode, foreign keys).
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import config

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL CHECK(source_type IN ('browser', 'server')),
  root_path TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
  total_files INTEGER NOT NULL DEFAULT 0,
  total_folders INTEGER NOT NULL DEFAULT 0,
  total_size INTEGER NOT NULL DEFAULT 0,
  processed_files INTEGER NOT NULL DEFAULT 0,
  current_file TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  error_message TEXT
);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  extension TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT,
  modified_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  accessed_at TEXT NOT NULL,
  sha256_hash TEXT,
  perceptual_hash TEXT,
  text_snippet TEXT,
  text_keywords TEXT,
  predicted_category TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0,
  user_category TEXT,
  is_corrected INTEGER NOT NULL DEFAULT 0,
  is_temp INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  quarantined_path TEXT,
  original_path TEXT
);

CREATE INDEX IF NOT EXISTS idx_files_scan_id ON files(scan_id);
CREATE INDEX IF NOT EXISTS idx_files_sha256 ON files(scan_id, sha256_hash);
CREATE INDEX IF NOT EXISTS idx_files_category ON files(scan_id, predicted_category);
CREATE INDEX IF NOT EXISTS idx_files_ext ON files(scan_id, extension);

CREATE TABLE IF NOT EXISTS folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  file_count INTEGER NOT NULL DEFAULT 0,
  is_empty INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_folders_scan_id ON folders(scan_id);

CREATE TABLE IF NOT EXISTS duplicates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  group_key TEXT NOT NULL,
  method TEXT NOT NULL CHECK(method IN ('exact_sha256', 'perceptual_image', 'text_similarity', 'metadata_size')),
  similarity_pct REAL NOT NULL,
  original_file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  duplicate_file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  wasted_bytes INTEGER NOT NULL DEFAULT 0,
  resolved INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_duplicates_scan_id ON duplicates(scan_id);

CREATE TABLE IF NOT EXISTS operations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id INTEGER REFERENCES scans(id) ON DELETE SET NULL,
  op_type TEXT NOT NULL,
  description TEXT NOT NULL,
  affected_count INTEGER NOT NULL DEFAULT 0,
  bytes_affected INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed',
  details_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS operation_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id INTEGER NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
  file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  source_path TEXT NOT NULL,
  target_path TEXT NOT NULL,
  source_name TEXT NOT NULL,
  target_name TEXT NOT NULL,
  restored INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_op_items_op_id ON operation_items(operation_id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bookmark_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_custom INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_id INTEGER REFERENCES files(id) ON DELETE SET NULL,
  scan_id INTEGER REFERENCES scans(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL DEFAULT 'server' CHECK(source_type IN ('browser', 'server')),
  root_path TEXT,
  relative_path TEXT,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  file_hash TEXT,
  extension TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  content_excerpt TEXT NOT NULL DEFAULT '',
  embedding_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_accessed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_category ON bookmarks(category);
CREATE INDEX IF NOT EXISTS idx_bookmarks_favorite ON bookmarks(is_favorite);
CREATE INDEX IF NOT EXISTS idx_bookmarks_file_path ON bookmarks(file_path);
CREATE INDEX IF NOT EXISTS idx_bookmarks_file_hash ON bookmarks(file_hash);
"""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def get_connection(db_path: str | None = None) -> sqlite3.Connection:
    target = db_path or config.DB_PATH
    Path(target).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(target, timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    initialize_schema(conn)
    return conn


def initialize_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA_SQL)
    seed_now = now_iso()
    conn.executemany(
        "INSERT OR IGNORE INTO bookmark_categories (name, is_custom, created_at) VALUES (?, 0, ?)",
        [(cat, seed_now) for cat in config.DEFAULT_BOOKMARK_CATEGORIES],
    )
    conn.executemany(
        "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
        [(k, json.dumps(v)) for k, v in config.DEFAULT_SETTINGS.items()],
    )
    conn.commit()


def rows_to_dicts(rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    return [dict(r) for r in rows]


def row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    return dict(row) if row is not None else None


def get_app_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    result: dict[str, Any] = dict(config.DEFAULT_SETTINGS)
    for row in rows:
        try:
            result[row["key"]] = json.loads(row["value"])
        except json.JSONDecodeError:
            result[row["key"]] = row["value"]
    return result


def update_app_settings(conn: sqlite3.Connection, patch: dict[str, Any]) -> dict[str, Any]:
    allowed_keys = set(config.DEFAULT_SETTINGS.keys())
    with conn:
        for key, value in (patch or {}).items():
            if key in allowed_keys and value is not None:
                conn.execute(
                    """
                    INSERT INTO settings (key, value) VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                    """,
                    (key, json.dumps(value)),
                )
    return get_app_settings(conn)
