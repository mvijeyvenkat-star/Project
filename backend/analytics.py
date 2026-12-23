"""
Storage Analytics & CSV Report export module for Sortiify's Python/Flask backend.
"""

from __future__ import annotations

import csv
import io
import sqlite3
from typing import Any

import db as db_mod
import security


def get_latest_or_specific_scan(
    conn: sqlite3.Connection, scan_id: int | None = None
) -> dict[str, Any] | None:
    if scan_id is not None:
        row = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    else:
        row = conn.execute("SELECT * FROM scans ORDER BY id DESC LIMIT 1").fetchone()
    return db_mod.row_to_dict(row)


def get_analytics_for_scan(conn: sqlite3.Connection, scan_id: int) -> dict[str, Any]:
    scan_row = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan_row:
        raise ValueError("Scan not found.")
    scan = dict(scan_row)
    settings = db_mod.get_app_settings(conn)

    totals = conn.execute(
        """
        SELECT COUNT(*) AS activeFiles,
               COALESCE(SUM(size_bytes), 0) AS activeSize,
               SUM(CASE WHEN is_temp = 1 THEN 1 ELSE 0 END) AS tempCount,
               COALESCE(SUM(CASE WHEN is_temp = 1 THEN size_bytes ELSE 0 END), 0) AS tempSize,
               SUM(CASE WHEN is_corrected = 1 THEN 1 ELSE 0 END) AS correctedCount,
               COALESCE(AVG(confidence), 0) AS avgConfidence
        FROM files
        WHERE scan_id = ? AND is_deleted = 0
        """,
        (scan_id,),
    ).fetchone()

    folder_stats = conn.execute(
        """
        SELECT COUNT(*) AS totalFolders,
               SUM(CASE WHEN is_empty = 1 THEN 1 ELSE 0 END) AS emptyFolders
        FROM folders
        WHERE scan_id = ?
        """,
        (scan_id,),
    ).fetchone()

    dup_stats = conn.execute(
        """
        SELECT COUNT(*) AS duplicateCount,
               COALESCE(SUM(d.wasted_bytes), 0) AS duplicateBytes
        FROM duplicates d
        JOIN files f ON f.id = d.duplicate_file_id
        WHERE d.scan_id = ? AND d.resolved = 0 AND f.is_deleted = 0
        """,
        (scan_id,),
    ).fetchone()

    dup_by_method = db_mod.rows_to_dicts(
        conn.execute(
            """
            SELECT d.method, COUNT(*) AS count, COALESCE(SUM(d.wasted_bytes), 0) AS bytes
            FROM duplicates d
            JOIN files f ON f.id = d.duplicate_file_id
            WHERE d.scan_id = ? AND d.resolved = 0 AND f.is_deleted = 0
            GROUP BY d.method
            """,
            (scan_id,),
        ).fetchall()
    )

    category_dist = db_mod.rows_to_dicts(
        conn.execute(
            """
            SELECT COALESCE(user_category, predicted_category) AS category,
                   COUNT(*) AS count,
                   COALESCE(SUM(size_bytes), 0) AS bytes
            FROM files
            WHERE scan_id = ? AND is_deleted = 0
            GROUP BY COALESCE(user_category, predicted_category)
            ORDER BY bytes DESC
            """,
            (scan_id,),
        ).fetchall()
    )

    ext_dist = db_mod.rows_to_dicts(
        conn.execute(
            """
            SELECT CASE WHEN extension = '' THEN '(no ext)' ELSE extension END AS extension,
                   COUNT(*) AS count,
                   COALESCE(SUM(size_bytes), 0) AS bytes
            FROM files
            WHERE scan_id = ? AND is_deleted = 0
            GROUP BY extension
            ORDER BY count DESC
            LIMIT 10
            """,
            (scan_id,),
        ).fetchall()
    )

    largest_files = db_mod.rows_to_dicts(
        conn.execute(
            """
            SELECT id, name, relative_path, extension, size_bytes,
                   COALESCE(user_category, predicted_category) AS category,
                   modified_at
            FROM files
            WHERE scan_id = ? AND is_deleted = 0
            ORDER BY size_bytes DESC
            LIMIT 10
            """,
            (scan_id,),
        ).fetchall()
    )

    org_stats = conn.execute(
        """
        SELECT COALESCE(SUM(affected_count), 0) AS filesOrganized
        FROM operations
        WHERE scan_id = ? AND op_type = 'organize' AND status = 'completed'
        """,
        (scan_id,),
    ).fetchone()

    quarantined_stats = conn.execute(
        """
        SELECT COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes
        FROM files
        WHERE scan_id = ? AND is_deleted = 1
        """,
        (scan_id,),
    ).fetchone()

    recent_activities = db_mod.rows_to_dicts(
        conn.execute(
            """
            SELECT * FROM operations
            WHERE scan_id = ? OR scan_id IS NULL
            ORDER BY id DESC
            LIMIT 12
            """,
            (scan_id,),
        ).fetchall()
    )

    dup_count = int(dup_stats["duplicateCount"] or 0)
    dup_bytes = int(dup_stats["duplicateBytes"] or 0)
    temp_count = int(totals["tempCount"] or 0)
    temp_bytes = int(totals["tempSize"] or 0)
    recoverable_bytes = dup_bytes + temp_bytes

    recommendations: list[dict[str, Any]] = []

    if dup_count > 0:
        recommendations.append(
            {
                "id": "rec-duplicates",
                "priority": "high",
                "category": "duplicates",
                "title": f"Review {dup_count} duplicate file{'s' if dup_count != 1 else ''}",
                "description": f"Multi-method analysis detected {dup_count} redundant files occupying {security.format_bytes(dup_bytes)}.",
                "potentialSavingsBytes": dup_bytes,
                "affectedCount": dup_count,
                "targetTab": "duplicates",
            }
        )

    if temp_count > 0:
        recommendations.append(
            {
                "id": "rec-temp",
                "priority": "high",
                "category": "cleanup",
                "title": f"Quarantine {temp_count} temporary or cache file{'s' if temp_count != 1 else ''}",
                "description": f"Temporary artifacts (.tmp, .bak, .DS_Store, partial downloads) consume {security.format_bytes(temp_bytes)}.",
                "potentialSavingsBytes": temp_bytes,
                "affectedCount": temp_count,
                "targetTab": "cleanup",
            }
        )

    root_files_row = conn.execute(
        "SELECT COUNT(*) AS cnt FROM files WHERE scan_id = ? AND is_deleted = 0 AND relative_path NOT LIKE '%/%'",
        (scan_id,),
    ).fetchone()
    unorganized_cnt = int(root_files_row["cnt"] or 0)
    if unorganized_cnt >= 3:
        recommendations.append(
            {
                "id": "rec-organize",
                "priority": "medium",
                "category": "organize",
                "title": f"Organize {unorganized_cnt} loose root files",
                "description": f"{unorganized_cnt} files sit directly in the root directory without category folders.",
                "potentialSavingsBytes": 0,
                "affectedCount": unorganized_cnt,
                "targetTab": "organizer",
            }
        )

    large_mb = int(settings.get("large_file_mb", 50))
    large_row = conn.execute(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes FROM files WHERE scan_id = ? AND is_deleted = 0 AND size_bytes >= ?",
        (scan_id, large_mb * 1024 * 1024),
    ).fetchone()
    large_cnt = int(large_row["cnt"] or 0)
    if large_cnt > 0:
        large_bytes = int(large_row["bytes"] or 0)
        recommendations.append(
            {
                "id": "rec-large",
                "priority": "medium",
                "category": "large_files",
                "title": f"Inspect {large_cnt} large file{'s' if large_cnt != 1 else ''} (>= {large_mb} MB)",
                "description": f"Large assets account for {security.format_bytes(large_bytes)} of storage in this folder.",
                "potentialSavingsBytes": large_bytes,
                "affectedCount": large_cnt,
                "targetTab": "cleanup",
            }
        )

    low_conf_row = conn.execute(
        "SELECT COUNT(*) AS cnt FROM files WHERE scan_id = ? AND is_deleted = 0 AND is_corrected = 0 AND confidence < 70",
        (scan_id,),
    ).fetchone()
    low_conf_cnt = int(low_conf_row["cnt"] or 0)
    if low_conf_cnt > 0:
        recommendations.append(
            {
                "id": "rec-classification",
                "priority": "low",
                "category": "classification",
                "title": f"Review {low_conf_cnt} low-confidence classification{'s' if low_conf_cnt != 1 else ''}",
                "description": "Confirming or overriding categories below 70% rule confidence updates matching file types in this scan.",
                "potentialSavingsBytes": 0,
                "affectedCount": low_conf_cnt,
                "targetTab": "classification",
            }
        )

    return {
        "scan": scan,
        "summary": {
            "totalFiles": int(totals["activeFiles"] or 0),
            "totalFolders": int(folder_stats["totalFolders"] or 0),
            "emptyFolders": int(folder_stats["emptyFolders"] or 0),
            "totalSizeBytes": int(totals["activeSize"] or 0),
            "duplicateCount": dup_count,
            "duplicateBytes": dup_bytes,
            "filesOrganized": int(org_stats["filesOrganized"] or 0),
            "recoverableBytes": recoverable_bytes,
            "tempCount": temp_count,
            "tempBytes": temp_bytes,
            "quarantinedCount": int(quarantined_stats["count"] or 0),
            "quarantinedBytes": int(quarantined_stats["bytes"] or 0),
            "avgConfidence": round(float(totals["avgConfidence"] or 0.0), 1),
            "correctedCount": int(totals["correctedCount"] or 0),
        },
        "categoryDistribution": category_dist,
        "extensionDistribution": ext_dist,
        "dupByMethod": dup_by_method,
        "largestFiles": largest_files,
        "recentActivities": recent_activities,
        "recommendations": recommendations,
    }


def generate_csv_report(conn: sqlite3.Connection, scan_id: int) -> str:
    analytics = get_analytics_for_scan(conn, scan_id)
    files = conn.execute(
        "SELECT * FROM files WHERE scan_id = ? ORDER BY size_bytes DESC",
        (scan_id,),
    ).fetchall()

    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["Sortiify Storage & Organization Report"])
    writer.writerow(["Root Path", analytics["scan"]["root_path"]])
    writer.writerow(["Source Type", analytics["scan"]["source_type"]])
    writer.writerow(["Scanned At", analytics["scan"]["completed_at"] or analytics["scan"]["started_at"]])
    writer.writerow(["Total Active Files", analytics["summary"]["totalFiles"]])
    writer.writerow(["Total Folders", analytics["summary"]["totalFolders"]])
    writer.writerow(["Total Storage", security.format_bytes(analytics["summary"]["totalSizeBytes"])])
    writer.writerow(["Duplicates Detected", analytics["summary"]["duplicateCount"]])
    writer.writerow(["Recoverable Space", security.format_bytes(analytics["summary"]["recoverableBytes"])])
    writer.writerow([])
    writer.writerow(["Category Distribution"])
    writer.writerow(["Category", "File Count", "Total Size"])
    for cat in analytics["categoryDistribution"]:
        writer.writerow([cat["category"], cat["count"], security.format_bytes(cat["bytes"])])
    writer.writerow([])
    writer.writerow(["Scanned Files Inventory"])
    writer.writerow(
        [
            "Name", "Relative Path", "Extension", "Size (Bytes)", "Size",
            "Category", "Confidence %", "Modified At", "Temp", "Status", "SHA-256",
        ]
    )
    for f in files:
        status = "Quarantined" if f["is_deleted"] == 1 else ("Deleted" if f["is_deleted"] == 2 else "Active")
        writer.writerow(
            [
                f["name"],
                f["relative_path"],
                f["extension"],
                f["size_bytes"],
                security.format_bytes(f["size_bytes"]),
                f["user_category"] or f["predicted_category"],
                f["confidence"],
                f["modified_at"],
                "Yes" if f["is_temp"] else "No",
                status,
                f["sha256_hash"] or "",
            ]
        )

    return buf.getvalue()
