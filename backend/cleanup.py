"""
Smart Cleanup Assistant for Sortiify's Python/Flask backend.
Identifies temporary clutter, large files, unused files, duplicates, and empty folders,
and supports reversible quarantine or confirmed permanent deletion.
"""

from __future__ import annotations

import os
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

import config
import db as db_mod
import security


def analyze_cleanup(conn: sqlite3.Connection, scan_id: int) -> dict[str, Any]:
    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan not found.")

    settings = db_mod.get_app_settings(conn)
    large_threshold = max(1, int(settings.get("large_file_mb", 50))) * 1024 * 1024
    unused_cutoff = (
        datetime.now(timezone.utc) - timedelta(days=max(1, int(settings.get("unused_days", 180))))
    ).isoformat().replace("+00:00", "Z")

    temp_files = db_mod.rows_to_dicts(
        conn.execute(
            "SELECT * FROM files WHERE scan_id = ? AND is_deleted = 0 AND is_temp = 1 ORDER BY size_bytes DESC",
            (scan_id,),
        ).fetchall()
    )
    large_files = db_mod.rows_to_dicts(
        conn.execute(
            "SELECT * FROM files WHERE scan_id = ? AND is_deleted = 0 AND size_bytes >= ? ORDER BY size_bytes DESC LIMIT 200",
            (scan_id, large_threshold),
        ).fetchall()
    )
    unused_files = db_mod.rows_to_dicts(
        conn.execute(
            "SELECT * FROM files WHERE scan_id = ? AND is_deleted = 0 AND modified_at < ? ORDER BY modified_at ASC LIMIT 200",
            (scan_id, unused_cutoff),
        ).fetchall()
    )
    duplicate_files = db_mod.rows_to_dicts(
        conn.execute(
            """
            SELECT f.*, d.similarity_pct, d.method
            FROM duplicates d
            JOIN files f ON f.id = d.duplicate_file_id
            WHERE d.scan_id = ? AND d.resolved = 0 AND f.is_deleted = 0
            ORDER BY f.size_bytes DESC
            """,
            (scan_id,),
        ).fetchall()
    )
    empty_folders = db_mod.rows_to_dicts(
        conn.execute(
            "SELECT id, path, relative_path FROM folders WHERE scan_id = ? AND is_empty = 1 ORDER BY relative_path ASC",
            (scan_id,),
        ).fetchall()
    )

    reclaim_map: dict[int, int] = {}
    for f in temp_files:
        reclaim_map[int(f["id"])] = int(f["size_bytes"] or 0)
    for f in duplicate_files:
        reclaim_map[int(f["id"])] = int(f["size_bytes"] or 0)

    return {
        "scanId": scan_id,
        "sourceType": scan["source_type"],
        "tempFiles": temp_files,
        "largeFiles": large_files,
        "unusedFiles": unused_files,
        "duplicateFiles": duplicate_files,
        "emptyFolders": empty_folders,
        "recoverableBytes": sum(reclaim_map.values()),
        "breakdownBytes": {
            "tempBytes": sum(int(f["size_bytes"] or 0) for f in temp_files),
            "duplicateBytes": sum(int(f["size_bytes"] or 0) for f in duplicate_files),
            "largeBytes": sum(int(f["size_bytes"] or 0) for f in large_files),
            "unusedBytes": sum(int(f["size_bytes"] or 0) for f in unused_files),
        },
    }


def execute_cleanup(
    conn: sqlite3.Connection,
    *,
    scan_id: int,
    file_ids: list[int] | None = None,
    empty_folder_ids: list[int] | None = None,
    mode: str = "quarantine",
    confirmed: bool = False,
) -> dict[str, Any]:
    if not confirmed:
        raise ValueError("Explicit user confirmation is required before cleanup or deletion.")

    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan not found.")

    now = db_mod.now_iso()
    sh_lines = ["#!/usr/bin/env bash", "set -e", f"# Sortiify Cleanup Script ({mode})"]
    ps_lines = [f"# Sortiify Cleanup Script ({mode})"]

    if mode == "remove_empty_folders":
        folder_ids = [int(fid) for fid in (empty_folder_ids or [])]
        if not folder_ids:
            raise ValueError("No empty folders selected.")
        placeholders = ",".join("?" for _ in folder_ids)
        folders = conn.execute(
            f"SELECT id, path, relative_path FROM folders WHERE scan_id = ? AND id IN ({placeholders}) AND is_empty = 1",
            (scan_id, *folder_ids),
        ).fetchall()

        removed = 0
        with conn:
            cur = conn.execute(
                """
                INSERT INTO operations
                  (scan_id, op_type, description, affected_count, bytes_affected, status, created_at)
                VALUES (?, 'cleanup_empty_dirs', ?, 0, 0, 'completed', ?)
                """,
                (scan_id, f"Removed {len(folders)} empty folders", now),
            )
            operation_id = int(cur.lastrowid)

            for folder in folders:
                if scan["source_type"] == "server":
                    safe_dir = security.resolve_safe_target(scan["root_path"], folder["relative_path"])
                    if os.path.isdir(safe_dir) and not os.listdir(safe_dir):
                        os.rmdir(safe_dir)
                        conn.execute("DELETE FROM folders WHERE id = ?", (folder["id"],))
                        removed += 1
                else:
                    conn.execute("DELETE FROM folders WHERE id = ?", (folder["id"],))
                    removed += 1
                    sh_lines.append(f'rmdir "{str(folder["relative_path"]).replace(chr(34), chr(92) + chr(34))}" 2>/dev/null || true')
                    ps_lines.append(f"Remove-Item -LiteralPath '{str(folder['relative_path']).replace(chr(39), chr(39)*2)}'")

            conn.execute("UPDATE operations SET affected_count = ? WHERE id = ?", (removed, operation_id))

        return {
            "operationId": operation_id,
            "affectedCount": removed,
            "bytesAffected": 0,
            "sourceType": scan["source_type"],
            "scriptSh": "\n".join(sh_lines),
            "scriptPs1": "\n".join(ps_lines),
        }

    ids = [int(fid) for fid in (file_ids or [])]
    if not ids:
        raise ValueError("No files selected for cleanup.")

    placeholders = ",".join("?" for _ in ids)
    files = conn.execute(
        f"SELECT * FROM files WHERE scan_id = ? AND id IN ({placeholders}) AND is_deleted = 0",
        (scan_id, *ids),
    ).fetchall()
    if not files:
        raise ValueError("No active files matched the selection.")

    op_type = "permanent_delete" if mode == "permanent_delete" else "quarantine"
    desc = (
        f'Permanently deleted {len(files)} files from "{scan["root_path"]}"'
        if mode == "permanent_delete"
        else f'Moved {len(files)} files to Sortiify Quarantine in "{scan["root_path"]}"'
    )

    quarantine_dir = (
        os.path.join(scan["root_path"], config.QUARANTINE_FOLDER_NAME)
        if scan["source_type"] == "server"
        else config.QUARANTINE_FOLDER_NAME
    )
    if scan["source_type"] == "server" and mode == "quarantine":
        os.makedirs(quarantine_dir, exist_ok=True)

    affected_count = 0
    bytes_affected = 0

    with conn:
        cur = conn.execute(
            """
            INSERT INTO operations
              (scan_id, op_type, description, affected_count, bytes_affected, status, created_at)
            VALUES (?, ?, ?, 0, 0, 'completed', ?)
            """,
            (scan_id, op_type, desc, now),
        )
        operation_id = int(cur.lastrowid)

        for f in files:
            if mode == "quarantine":
                if scan["source_type"] == "server":
                    q_name = f"{operation_id}_{f['id']}_{f['name']}"
                    q_path = os.path.join(quarantine_dir, q_name)
                    if os.path.isfile(f["path"]):
                        os.replace(f["path"], q_path)
                        conn.execute(
                            """
                            INSERT INTO operation_items
                              (operation_id, file_id, source_path, target_path, source_name, target_name, restored)
                            VALUES (?, ?, ?, ?, ?, ?, 0)
                            """,
                            (operation_id, f["id"], f["path"], q_path, f["name"], q_name),
                        )
                        conn.execute(
                            "UPDATE files SET is_deleted = 1, quarantined_path = ?, original_path = COALESCE(original_path, ?) WHERE id = ?",
                            (q_path, f["path"], f["id"]),
                        )
                        conn.execute(
                            "UPDATE duplicates SET resolved = 1 WHERE duplicate_file_id = ? OR original_file_id = ?",
                            (f["id"], f["id"]),
                        )
                        affected_count += 1
                        bytes_affected += int(f["size_bytes"] or 0)
                else:
                    q_rel = f"{config.QUARANTINE_FOLDER_NAME}/{operation_id}_{f['name']}"
                    conn.execute(
                        """
                        INSERT INTO operation_items
                          (operation_id, file_id, source_path, target_path, source_name, target_name, restored)
                        VALUES (?, ?, ?, ?, ?, ?, 0)
                        """,
                        (operation_id, f["id"], f["relative_path"], q_rel, f["name"], f["name"]),
                    )
                    conn.execute(
                        "UPDATE files SET is_deleted = 1, quarantined_path = ?, original_path = COALESCE(original_path, ?) WHERE id = ?",
                        (q_rel, f["relative_path"], f["id"]),
                    )
                    conn.execute(
                        "UPDATE duplicates SET resolved = 1 WHERE duplicate_file_id = ? OR original_file_id = ?",
                        (f["id"], f["id"]),
                    )
                    affected_count += 1
                    bytes_affected += int(f["size_bytes"] or 0)
                    sh_lines.append(
                        f'mkdir -p "{config.QUARANTINE_FOLDER_NAME}" && mv -n "{str(f["relative_path"]).replace(chr(34), chr(92) + chr(34))}" "{q_rel}"'
                    )
                    ps_lines.append(
                        f"New-Item -ItemType Directory -Force -Path '{config.QUARANTINE_FOLDER_NAME}' | Out-Null; Move-Item -LiteralPath '{str(f['relative_path']).replace(chr(39), chr(39)*2)}' -Destination '{q_rel}'"
                    )
            else:
                if scan["source_type"] == "server" and os.path.isfile(f["path"]):
                    os.unlink(f["path"])
                conn.execute("UPDATE files SET is_deleted = 2, quarantined_path = NULL WHERE id = ?", (f["id"],))
                conn.execute(
                    "UPDATE duplicates SET resolved = 1 WHERE duplicate_file_id = ? OR original_file_id = ?",
                    (f["id"], f["id"]),
                )
                affected_count += 1
                bytes_affected += int(f["size_bytes"] or 0)
                sh_lines.append(f'rm -f "{str(f["relative_path"]).replace(chr(34), chr(92) + chr(34))}"')
                ps_lines.append(f"Remove-Item -LiteralPath '{str(f['relative_path']).replace(chr(39), chr(39)*2)}' -Force")

        conn.execute(
            "UPDATE operations SET affected_count = ?, bytes_affected = ? WHERE id = ?",
            (affected_count, bytes_affected, operation_id),
        )

    return {
        "operationId": operation_id,
        "affectedCount": affected_count,
        "bytesAffected": bytes_affected,
        "sourceType": scan["source_type"],
        "scriptSh": "\n".join(sh_lines),
        "scriptPs1": "\n".join(ps_lines),
    }
