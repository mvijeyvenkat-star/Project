"""
Smart Organizer for Sortiify's Python/Flask backend.
Plans and safely executes file moves by type, date, size, or custom rules,
with collision-safe naming, rollback tracking, and optional OS scripts.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import db as db_mod
import security


def _get_target_folder(
    file_row: sqlite3.Row,
    scheme: str,
    custom_rules: list[dict[str, Any]] | None = None,
) -> str:
    effective_category = str(file_row["user_category"] or file_row["predicted_category"] or "Documents")

    if scheme == "custom" and custom_rules:
        for rule in custom_rules:
            pattern = str(rule.get("pattern") or "").strip().lower()
            if not pattern:
                continue
            folder = security.sanitize_relative_path(str(rule.get("targetFolder") or "")) or "Custom"
            match_type = str(rule.get("matchType") or "")
            if match_type == "extension":
                norm_ext = pattern if pattern.startswith(".") else f".{pattern}"
                if str(file_row["extension"] or "").lower() == norm_ext:
                    return folder
            elif match_type == "keyword":
                if pattern in str(file_row["name"] or "").lower():
                    return folder
            elif match_type == "category":
                if effective_category.lower() == pattern:
                    return folder
        return f"Sorted/{effective_category}"

    if scheme == "date":
        raw_mod = str(file_row["modified_at"] or "")
        try:
            dt = datetime.fromisoformat(raw_mod.replace("Z", "+00:00"))
            return f"{dt.year}/{dt.year}-{dt.month:02d}"
        except ValueError:
            return "Undated"

    if scheme == "size":
        size_b = int(file_row["size_bytes"] or 0)
        if size_b < 1024 * 1024:
            return "Size_Small_Under_1MB"
        if size_b <= 50 * 1024 * 1024:
            return "Size_Medium_1_to_50MB"
        return "Size_Large_Over_50MB"

    return re.sub(r"\s*&\s*", "_", effective_category)


def _unique_target_path(target_path: str) -> str:
    if not os.path.exists(target_path):
        return target_path
    p = Path(target_path)
    for counter in range(1, 1000):
        candidate = p.with_name(f"{p.stem}_{counter}{p.suffix}")
        if not candidate.exists():
            return str(candidate)
    return str(p.with_name(f"{p.stem}_{int(time.time() * 1000)}{p.suffix}"))


def preview_organization(
    conn: sqlite3.Connection,
    *,
    scan_id: int,
    scheme: str = "type",
    custom_rules: list[dict[str, Any]] | None = None,
    file_ids: list[int] | None = None,
) -> dict[str, Any]:
    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan not found.")

    files = conn.execute(
        "SELECT * FROM files WHERE scan_id = ? AND is_deleted = 0 ORDER BY name ASC",
        (scan_id,),
    ).fetchall()

    if file_ids:
        id_set = {int(fid) for fid in file_ids}
        files = [f for f in files if int(f["id"]) in id_set]

    folder_agg: dict[str, dict[str, int]] = {}
    items: list[dict[str, Any]] = []

    for f in files:
        target_folder = _get_target_folder(f, scheme, custom_rules)
        target_rel = f"{target_folder}/{f['name']}"
        already = f["relative_path"] == target_rel
        if not already:
            agg = folder_agg.setdefault(target_folder, {"count": 0, "totalBytes": 0})
            agg["count"] += 1
            agg["totalBytes"] += int(f["size_bytes"] or 0)

        items.append(
            {
                "fileId": int(f["id"]),
                "name": f["name"],
                "sizeBytes": int(f["size_bytes"] or 0),
                "category": f["user_category"] or f["predicted_category"],
                "currentRelativePath": f["relative_path"],
                "targetRelativePath": target_rel,
                "targetFolder": target_folder,
                "alreadyOrganized": already,
            }
        )

    summary_by_folder = sorted(
        [{"folder": k, **v} for k, v in folder_agg.items()],
        key=lambda x: x["count"],
        reverse=True,
    )

    return {
        "scanSourceType": scan["source_type"],
        "rootPath": scan["root_path"],
        "items": items,
        "summaryByFolder": summary_by_folder,
    }


def execute_organization(
    conn: sqlite3.Connection,
    *,
    scan_id: int,
    scheme: str = "type",
    custom_rules: list[dict[str, Any]] | None = None,
    file_ids: list[int] | None = None,
) -> dict[str, Any]:
    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan not found.")

    preview = preview_organization(
        conn, scan_id=scan_id, scheme=scheme, custom_rules=custom_rules, file_ids=file_ids
    )
    actionable = [item for item in preview["items"] if not item["alreadyOrganized"]]
    if not actionable:
        raise ValueError("All selected files are already organized according to this rule.")

    now = db_mod.now_iso()
    moves: list[dict[str, Any]] = []
    bytes_affected = 0

    sh_lines = [
        "#!/usr/bin/env bash",
        "set -e",
        f"# Sortiify Organization Plan ({scheme}) for {scan['root_path']}",
    ]
    ps_lines = [f"# Sortiify Organization Plan ({scheme}) for {scan['root_path']}"]

    file_rows = {
        int(r["id"]): r
        for r in conn.execute("SELECT * FROM files WHERE scan_id = ?", (scan_id,)).fetchall()
    }

    with conn:
        cur = conn.execute(
            """
            INSERT INTO operations
              (scan_id, op_type, description, affected_count, bytes_affected, status, details_json, created_at)
            VALUES (?, 'organize', ?, 0, 0, 'completed', ?, ?)
            """,
            (
                scan_id,
                f'Organized {len(actionable)} files by {scheme} in "{scan["root_path"]}"',
                json.dumps({"scheme": scheme, "sourceType": scan["source_type"]}),
                now,
            ),
        )
        operation_id = int(cur.lastrowid)

        for item in actionable:
            f = file_rows.get(item["fileId"])
            if not f:
                continue

            if scan["source_type"] == "server":
                safe_target = security.resolve_safe_target(scan["root_path"], item["targetRelativePath"])
                os.makedirs(os.path.dirname(safe_target), exist_ok=True)
                final_dest = _unique_target_path(safe_target)
                if os.path.isfile(f["path"]):
                    os.replace(f["path"], final_dest)
                    final_rel = os.path.relpath(final_dest, scan["root_path"]).replace("\\", "/")
                    conn.execute(
                        """
                        INSERT INTO operation_items
                          (operation_id, file_id, source_path, target_path, source_name, target_name, restored)
                        VALUES (?, ?, ?, ?, ?, ?, 0)
                        """,
                        (operation_id, f["id"], f["path"], final_dest, f["name"], os.path.basename(final_dest)),
                    )
                    conn.execute(
                        "UPDATE files SET path = ?, relative_path = ?, original_path = COALESCE(original_path, ?) WHERE id = ?",
                        (final_dest, final_rel, f["path"], f["id"]),
                    )
                    moves.append({"fileId": int(f["id"]), "from": f["relative_path"], "to": final_rel})
                    bytes_affected += int(f["size_bytes"] or 0)
            else:
                conn.execute(
                    """
                    INSERT INTO operation_items
                      (operation_id, file_id, source_path, target_path, source_name, target_name, restored)
                    VALUES (?, ?, ?, ?, ?, ?, 0)
                    """,
                    (operation_id, f["id"], f["relative_path"], item["targetRelativePath"], f["name"], f["name"]),
                )
                conn.execute(
                    "UPDATE files SET path = ?, relative_path = ?, original_path = COALESCE(original_path, ?) WHERE id = ?",
                    (item["targetRelativePath"], item["targetRelativePath"], f["relative_path"], f["id"]),
                )
                moves.append(
                    {"fileId": int(f["id"]), "from": f["relative_path"], "to": item["targetRelativePath"]}
                )
                bytes_affected += int(f["size_bytes"] or 0)

                dir_sh = item["targetFolder"].replace('"', '\\"')
                from_sh = str(f["relative_path"]).replace('"', '\\"')
                to_sh = item["targetRelativePath"].replace('"', '\\"')
                sh_lines.append(f'mkdir -p "{dir_sh}" && mv -n "{from_sh}" "{to_sh}"')

                dir_ps = item["targetFolder"].replace("'", "''")
                from_ps = str(f["relative_path"]).replace("'", "''")
                to_ps = item["targetRelativePath"].replace("'", "''")
                ps_lines.append(
                    f"New-Item -ItemType Directory -Force -Path '{dir_ps}' | Out-Null; Move-Item -LiteralPath '{from_ps}' -Destination '{to_ps}'"
                )

        conn.execute(
            "UPDATE operations SET affected_count = ?, bytes_affected = ? WHERE id = ?",
            (len(moves), bytes_affected, operation_id),
        )

    return {
        "operationId": operation_id,
        "movedCount": len(moves),
        "bytesAffected": bytes_affected,
        "sourceType": scan["source_type"],
        "scriptSh": "\n".join(sh_lines),
        "scriptPs1": "\n".join(ps_lines),
        "moves": moves,
    }
