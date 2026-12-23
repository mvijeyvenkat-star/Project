"""
Recovery, Quarantine & Undo rollback module for Sortiify's Python/Flask backend.
"""

from __future__ import annotations

import os
import sqlite3
from typing import Any

import db as db_mod


def get_quarantined_items(
    conn: sqlite3.Connection, scan_id: int | None = None
) -> list[dict[str, Any]]:
    if scan_id is not None:
        rows = conn.execute(
            """
            SELECT f.*, s.source_type, s.root_path
            FROM files f
            JOIN scans s ON s.id = f.scan_id
            WHERE f.scan_id = ? AND f.is_deleted = 1
            ORDER BY f.id DESC
            """,
            (scan_id,),
        ).fetchall()
    else:
        rows = conn.execute(
            """
            SELECT f.*, s.source_type, s.root_path
            FROM files f
            JOIN scans s ON s.id = f.scan_id
            WHERE f.is_deleted = 1
            ORDER BY f.id DESC
            """
        ).fetchall()
    return db_mod.rows_to_dicts(rows)


def restore_quarantined_files(conn: sqlite3.Connection, file_ids: list[int]) -> dict[str, int]:
    ids = [int(fid) for fid in (file_ids or [])]
    if not ids:
        raise ValueError("Select at least one quarantined file to restore.")

    placeholders = ",".join("?" for _ in ids)
    items = conn.execute(
        f"""
        SELECT f.*, s.source_type, s.root_path
        FROM files f
        JOIN scans s ON s.id = f.scan_id
        WHERE f.id IN ({placeholders}) AND f.is_deleted = 1
        """,
        tuple(ids),
    ).fetchall()
    if not items:
        raise ValueError("No recoverable quarantined files found for selection.")

    now = db_mod.now_iso()
    scan_id = items[0]["scan_id"]
    restored_count = 0
    bytes_affected = 0

    with conn:
        cur = conn.execute(
            """
            INSERT INTO operations
              (scan_id, op_type, description, affected_count, bytes_affected, status, created_at)
            VALUES (?, 'restore', ?, 0, 0, 'completed', ?)
            """,
            (scan_id, f"Restored {len(items)} quarantined files", now),
        )
        operation_id = int(cur.lastrowid)

        for item in items:
            if item["source_type"] == "server":
                dest = item["original_path"] or item["path"]
                q_path = item["quarantined_path"]
                if q_path and os.path.isfile(q_path):
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    os.replace(q_path, dest)

            conn.execute(
                """
                UPDATE files
                SET is_deleted = 0,
                    quarantined_path = NULL,
                    path = COALESCE(original_path, path)
                WHERE id = ?
                """,
                (item["id"],),
            )
            conn.execute(
                "UPDATE duplicates SET resolved = 0 WHERE duplicate_file_id = ?",
                (item["id"],),
            )
            restored_count += 1
            bytes_affected += int(item["size_bytes"] or 0)

        conn.execute(
            "UPDATE operations SET affected_count = ?, bytes_affected = ? WHERE id = ?",
            (restored_count, bytes_affected, operation_id),
        )

    return {"operationId": operation_id, "restoredCount": restored_count}


def purge_quarantined_files(
    conn: sqlite3.Connection, file_ids: list[int], confirmed: bool
) -> dict[str, int]:
    if not confirmed:
        raise ValueError("Permanent deletion requires explicit confirmation.")
    ids = [int(fid) for fid in (file_ids or [])]
    if not ids:
        raise ValueError("Select at least one quarantined file to permanently delete.")

    placeholders = ",".join("?" for _ in ids)
    items = conn.execute(
        f"""
        SELECT f.*, s.source_type, s.root_path
        FROM files f
        JOIN scans s ON s.id = f.scan_id
        WHERE f.id IN ({placeholders}) AND f.is_deleted = 1
        """,
        tuple(ids),
    ).fetchall()
    if not items:
        raise ValueError("No quarantined files found for deletion.")

    purged_count = 0
    bytes_freed = 0
    now = db_mod.now_iso()

    with conn:
        for item in items:
            q_path = item["quarantined_path"]
            if item["source_type"] == "server" and q_path and os.path.isfile(q_path):
                os.unlink(q_path)
            conn.execute(
                "UPDATE files SET is_deleted = 2, quarantined_path = NULL WHERE id = ?",
                (item["id"],),
            )
            purged_count += 1
            bytes_freed += int(item["size_bytes"] or 0)

        conn.execute(
            """
            INSERT INTO operations
              (scan_id, op_type, description, affected_count, bytes_affected, status, created_at)
            VALUES (?, 'permanent_delete', ?, ?, ?, 'completed', ?)
            """,
            (
                items[0]["scan_id"],
                f"Permanently purged {purged_count} quarantined files",
                purged_count,
                bytes_freed,
                now,
            ),
        )

    return {"purgedCount": purged_count, "bytesFreed": bytes_freed}


def undo_operation(conn: sqlite3.Connection, operation_id: int) -> dict[str, int]:
    op = conn.execute("SELECT * FROM operations WHERE id = ?", (operation_id,)).fetchone()
    if not op:
        raise ValueError("Operation record not found.")
    if op["status"] == "undone":
        raise ValueError("This operation has already been undone.")
    if op["op_type"] not in {"organize", "rename", "quarantine"}:
        raise ValueError(f'Operations of type "{op["op_type"]}" cannot be automatically rolled back.')

    scan = (
        conn.execute("SELECT * FROM scans WHERE id = ?", (op["scan_id"],)).fetchone()
        if op["scan_id"] is not None
        else None
    )

    items = conn.execute(
        "SELECT * FROM operation_items WHERE operation_id = ? AND restored = 0 ORDER BY id DESC",
        (operation_id,),
    ).fetchall()
    if not items:
        raise ValueError("No reversible file movements found for this operation.")

    now = db_mod.now_iso()
    restored_count = 0

    with conn:
        cur = conn.execute(
            """
            INSERT INTO operations
              (scan_id, op_type, description, affected_count, bytes_affected, status, created_at)
            VALUES (?, 'undo', ?, 0, ?, 'completed', ?)
            """,
            (
                op["scan_id"],
                f'Rolled back operation #{op["id"]}: {op["description"]}',
                op["bytes_affected"],
                now,
            ),
        )
        undo_op_id = int(cur.lastrowid)

        for item in items:
            if scan and scan["source_type"] == "server" and os.path.isfile(item["target_path"]):
                os.makedirs(os.path.dirname(item["source_path"]), exist_ok=True)
                os.replace(item["target_path"], item["source_path"])

            if item["file_id"] is not None:
                if scan and scan["source_type"] == "server":
                    restored_rel = os.path.relpath(item["source_path"], scan["root_path"]).replace("\\", "/")
                else:
                    restored_rel = item["source_path"]
                conn.execute(
                    """
                    UPDATE files
                    SET name = ?,
                        path = ?,
                        relative_path = ?,
                        is_deleted = 0,
                        quarantined_path = NULL
                    WHERE id = ?
                    """,
                    (item["source_name"], item["source_path"], restored_rel, item["file_id"]),
                )

            conn.execute("UPDATE operation_items SET restored = 1 WHERE id = ?", (item["id"],))
            restored_count += 1

        conn.execute("UPDATE operations SET status = 'undone' WHERE id = ?", (operation_id,))
        conn.execute(
            "UPDATE operations SET affected_count = ? WHERE id = ?",
            (restored_count, undo_op_id),
        )

    return {"undoOperationId": undo_op_id, "restoredCount": restored_count}
