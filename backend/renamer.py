"""
Bulk Renamer for Sortiify's Python/Flask backend.
Supports prefix, suffix, find/replace (plain or regex), pattern tokens,
numbering, case transforms, conflict detection, rollback, and OS scripts.
"""

from __future__ import annotations

import json
import os
import posixpath
import re
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any

import db as db_mod
import security


def _sanitize_filename_segment(name: str) -> str:
    return re.sub(r'[<>:"/\\|?*\x00]', "_", name).strip()


def _apply_case_transform(text: str, mode: str | None) -> str:
    if not mode or mode == "none":
        return text
    if mode == "lower":
        return text.lower()
    if mode == "upper":
        return text.upper()
    if mode == "title":
        spaced = re.sub(r"[_-]+", " ", text)
        return re.sub(r"\b\w", lambda m: m.group(0).upper(), spaced)
    if mode == "kebab":
        spaced = re.sub(r"([a-z])([A-Z])", r"\1-\2", text)
        return re.sub(r"[\s_]+", "-", spaced).lower()
    if mode == "snake":
        spaced = re.sub(r"([a-z])([A-Z])", r"\1_\2", text)
        return re.sub(r"[\s-]+", "_", spaced).lower()
    return text


def preview_bulk_rename(conn: sqlite3.Connection, config_data: dict[str, Any]) -> dict[str, Any]:
    scan_id = int(config_data.get("scanId") or 0)
    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan not found.")

    raw_ids = config_data.get("fileIds") or []
    if not raw_ids:
        return {"scanSourceType": scan["source_type"], "items": []}

    all_files = conn.execute(
        "SELECT * FROM files WHERE scan_id = ? AND is_deleted = 0", (scan_id,)
    ).fetchall()

    selected_set = {int(fid) for fid in raw_ids}
    selected = [f for f in all_files if int(f["id"]) in selected_set]
    existing_paths = {str(f["relative_path"]) for f in all_files if int(f["id"]) not in selected_set}

    prefix = str(config_data.get("prefix") or "")
    suffix = str(config_data.get("suffix") or "")
    find_text = str(config_data.get("findText") or "")
    replace_text = str(config_data.get("replaceText") or "")
    use_regex = bool(config_data.get("useRegex", False))
    pattern = str(config_data.get("pattern") or "")
    case_mode = str(config_data.get("caseMode") or "none")
    start_num = int(config_data.get("numberingStart") if config_data.get("numberingStart") is not None else 1)
    pad = max(1, min(6, int(config_data.get("numberingPad") if config_data.get("numberingPad") is not None else 3)))

    seen_targets: set[str] = set()
    items: list[dict[str, Any]] = []

    for idx, f in enumerate(selected):
        p = Path(str(f["name"]))
        ext = p.suffix
        stem = p.stem if ext else p.name

        if find_text:
            if use_regex:
                try:
                    stem = re.sub(find_text, replace_text, stem)
                except re.error:
                    pass
            else:
                stem = stem.replace(find_text, replace_text)

        stem = _apply_case_transform(stem, case_mode)

        try:
            mod_dt = datetime.fromisoformat(str(f["modified_at"] or "").replace("Z", "+00:00"))
            yyyy, mm, dd = f"{mod_dt.year:04d}", f"{mod_dt.month:02d}", f"{mod_dt.day:02d}"
        except ValueError:
            yyyy, mm, dd = "2026", "01", "01"
        date_token = f"{yyyy}-{mm}-{dd}"
        num_token = str(start_num + idx).zfill(pad)

        if pattern.strip():
            new_name = (
                pattern.replace("{prefix}", prefix)
                .replace("{suffix}", suffix)
                .replace("{name}", stem)
                .replace("{date}", date_token)
                .replace("{YYYY}", yyyy)
                .replace("{MM}", mm)
                .replace("{DD}", dd)
                .replace("{num}", num_token)
                .replace("{ext}", ext)
            )
        else:
            new_name = f"{prefix}{stem}{suffix}{ext}"

        new_name = _sanitize_filename_segment(new_name) or str(f["name"])

        dir_part = posixpath.dirname(str(f["relative_path"]))
        new_rel = new_name if dir_part in {"", "."} else f"{dir_part}/{new_name}"
        has_conflict = new_rel in existing_paths or new_rel in seen_targets
        seen_targets.add(new_rel)

        items.append(
            {
                "fileId": int(f["id"]),
                "originalName": f["name"],
                "newName": new_name,
                "relativePath": f["relative_path"],
                "newRelativePath": new_rel,
                "hasConflict": has_conflict,
                "unchanged": new_name == f["name"],
            }
        )

    return {"scanSourceType": scan["source_type"], "items": items}


def execute_bulk_rename(conn: sqlite3.Connection, config_data: dict[str, Any]) -> dict[str, Any]:
    scan_id = int(config_data.get("scanId") or 0)
    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan not found.")

    preview = preview_bulk_rename(conn, config_data)
    conflicts = [i for i in preview["items"] if i["hasConflict"]]
    if conflicts:
        raise ValueError(
            f'Filename collision detected for "{conflicts[0]["newName"]}". Adjust pattern or numbering to resolve conflicts.'
        )

    actionable = [i for i in preview["items"] if not i["unchanged"]]
    if not actionable:
        raise ValueError("No filenames were changed by the current rename rule.")

    now = db_mod.now_iso()
    file_rows = {
        int(r["id"]): r
        for r in conn.execute("SELECT * FROM files WHERE scan_id = ?", (scan_id,)).fetchall()
    }
    renames: list[dict[str, Any]] = []
    bytes_affected = 0
    sh_lines = ["#!/usr/bin/env bash", "set -e", f"# Sortiify Bulk Rename Script for {scan['root_path']}"]
    ps_lines = [f"# Sortiify Bulk Rename Script for {scan['root_path']}"]

    with conn:
        cur = conn.execute(
            """
            INSERT INTO operations
              (scan_id, op_type, description, affected_count, bytes_affected, status, details_json, created_at)
            VALUES (?, 'rename', ?, 0, 0, 'completed', ?, ?)
            """,
            (
                scan_id,
                f'Bulk renamed {len(actionable)} files in "{scan["root_path"]}"',
                json.dumps({"pattern": config_data.get("pattern") or "prefix/suffix/replace"}),
                now,
            ),
        )
        operation_id = int(cur.lastrowid)

        for item in actionable:
            f = file_rows.get(item["fileId"])
            if not f:
                continue

            if scan["source_type"] == "server":
                safe_target = security.resolve_safe_target(scan["root_path"], item["newRelativePath"])
                if os.path.isfile(f["path"]) and not os.path.exists(safe_target):
                    os.replace(f["path"], safe_target)
                    conn.execute(
                        """
                        INSERT INTO operation_items
                          (operation_id, file_id, source_path, target_path, source_name, target_name, restored)
                        VALUES (?, ?, ?, ?, ?, ?, 0)
                        """,
                        (operation_id, f["id"], f["path"], safe_target, f["name"], item["newName"]),
                    )
                    conn.execute(
                        "UPDATE files SET name = ?, path = ?, relative_path = ? WHERE id = ?",
                        (item["newName"], safe_target, item["newRelativePath"], f["id"]),
                    )
                    renames.append(
                        {
                            "fileId": int(f["id"]),
                            "from": f["relative_path"],
                            "to": item["newRelativePath"],
                            "newName": item["newName"],
                        }
                    )
                    bytes_affected += int(f["size_bytes"] or 0)
            else:
                conn.execute(
                    """
                    INSERT INTO operation_items
                      (operation_id, file_id, source_path, target_path, source_name, target_name, restored)
                    VALUES (?, ?, ?, ?, ?, ?, 0)
                    """,
                    (operation_id, f["id"], f["relative_path"], item["newRelativePath"], f["name"], item["newName"]),
                )
                conn.execute(
                    "UPDATE files SET name = ?, path = ?, relative_path = ? WHERE id = ?",
                    (item["newName"], item["newRelativePath"], item["newRelativePath"], f["id"]),
                )
                renames.append(
                    {
                        "fileId": int(f["id"]),
                        "from": f["relative_path"],
                        "to": item["newRelativePath"],
                        "newName": item["newName"],
                    }
                )
                bytes_affected += int(f["size_bytes"] or 0)

                from_sh = str(f["relative_path"]).replace('"', '\\"')
                to_sh = item["newRelativePath"].replace('"', '\\"')
                sh_lines.append(f'mv -n "{from_sh}" "{to_sh}"')

                from_ps = str(f["relative_path"]).replace("'", "''")
                new_ps = item["newName"].replace("'", "''")
                ps_lines.append(f"Rename-Item -LiteralPath '{from_ps}' -NewName '{new_ps}'")

        conn.execute(
            "UPDATE operations SET affected_count = ?, bytes_affected = ? WHERE id = ?",
            (len(renames), bytes_affected, operation_id),
        )

    return {
        "operationId": operation_id,
        "renamedCount": len(renames),
        "sourceType": scan["source_type"],
        "scriptSh": "\n".join(sh_lines),
        "scriptPs1": "\n".join(ps_lines),
        "renames": renames,
    }
