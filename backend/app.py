"""
Sortiify Python / Flask Backend (Complete 41-Endpoint Offline Edition).

Serves all 10 Sortiify features over REST (`/api/*`) backed by SQLite
(`data/sortiify.db`, WAL mode, foreign keys) plus the built Vite frontend (`dist/`)
when running standalone:

    pip install -r backend/requirements.txt
    python backend/app.py
"""

from __future__ import annotations

import math
import os
import sqlite3
from pathlib import Path
from typing import Any

from flask import Flask, Response, g, jsonify, request, send_file, send_from_directory
from flask_cors import CORS

import analytics
import bookmarks
import cleanup
import config
import db as db_mod
import duplicates
import file_utils
import organizer
import recovery
import renamer
import scanner
import security
import smart_classifier

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 15 * 1024 * 1024

CORS(
    app,
    origins=[
        r"^http://127\.0\.0\.1(:\d+)?$",
        r"^http://localhost(:\d+)?$",
        "tauri://localhost",
    ],
)


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        g.db = db_mod.get_connection(config.DB_PATH)
    return g.db


@app.teardown_appcontext
def close_db(_exc: BaseException | None) -> None:
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def _parse_int(value: Any, default: int | None = None) -> int | None:
    if value is None or value == "":
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _parse_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        num = float(value)
        return num if math.isfinite(num) else None
    except (TypeError, ValueError):
        return None


def _get_json_body() -> dict[str, Any]:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


# =========================================================================
# 1. Health & Safe Server Directory Browser
# =========================================================================
@app.route("/api/health", methods=["GET"])
def api_health() -> Response:
    get_db()
    return jsonify({"ok": True, "backend": "flask", "timestamp": db_mod.now_iso()})


@app.route("/api/fs/browse", methods=["GET"])
def api_fs_browse() -> Response | tuple[Response, int]:
    try:
        raw_path = request.args.get("path", "").strip()
        data = scanner.list_safe_directory_entries(raw_path or None)
        return jsonify(data)
    except Exception as err:
        return jsonify({"error": str(err) or "Unable to browse directory"}), 400


# =========================================================================
# 2. Scans Lifecycle (Server + Browser Folder Picker)
# =========================================================================
@app.route("/api/scans", methods=["GET"])
def api_list_scans() -> Response:
    rows = get_db().execute("SELECT * FROM scans ORDER BY id DESC LIMIT 30").fetchall()
    return jsonify({"scans": db_mod.rows_to_dicts(rows)})


@app.route("/api/scans/<int:scan_id>", methods=["DELETE"])
def api_delete_scan(scan_id: int) -> Response:
    conn = get_db()
    with conn:
        conn.execute("DELETE FROM scans WHERE id = ?", (scan_id,))
    return jsonify({"deleted": True})


@app.route("/api/scan/server", methods=["POST"])
def api_start_server_scan() -> Response | tuple[Response, int]:
    body = _get_json_body()
    try:
        dir_path = str(body.get("path") or "")
        scan = scanner.start_server_scan(get_db(), dir_path, db_path=config.DB_PATH)
        return jsonify({"scan": scan}), 202
    except Exception as err:
        return jsonify({"error": str(err) or "Failed to start scan"}), 400


@app.route("/api/scan/<int:scan_id>/status", methods=["GET"])
def api_scan_status(scan_id: int) -> Response | tuple[Response, int]:
    row = get_db().execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not row:
        return jsonify({"error": "Scan not found"}), 404
    return jsonify({"scan": dict(row)})


@app.route("/api/scan/browser/start", methods=["POST"])
def api_start_browser_scan() -> Response | tuple[Response, int]:
    body = _get_json_body()
    try:
        root_name = str(body.get("rootName") or "Selected Computer Folder")
        total_files = _parse_int(body.get("totalFiles"), 0) or 0
        scan = scanner.start_browser_scan(get_db(), root_name=root_name, total_files=total_files)
        return jsonify({"scan": scan}), 201
    except Exception as err:
        return jsonify({"error": str(err) or "Failed to initialize scan"}), 400


@app.route("/api/scan/browser/<int:scan_id>/batch", methods=["POST"])
def api_browser_scan_batch(scan_id: int) -> Response | tuple[Response, int]:
    body = _get_json_body()
    files = body.get("files")
    if not isinstance(files, list) or len(files) == 0:
        return jsonify({"error": "Batch files array is required"}), 400
    try:
        result = scanner.ingest_browser_batch(get_db(), scan_id, files)
        return jsonify(result)
    except Exception as err:
        return jsonify({"error": str(err) or "Batch ingestion failed"}), 400


@app.route("/api/scan/browser/<int:scan_id>/finalize", methods=["POST"])
def api_browser_scan_finalize(scan_id: int) -> Response | tuple[Response, int]:
    try:
        result = scanner.finalize_browser_scan(get_db(), scan_id)
        return jsonify(result)
    except Exception as err:
        return jsonify({"error": str(err) or "Failed to finalize scan"}), 400


# =========================================================================
# 3. Overview & Storage Analytics
# =========================================================================
@app.route("/api/analytics", methods=["GET"])
def api_analytics() -> Response | tuple[Response, int]:
    try:
        requested_id = _parse_int(request.args.get("scanId"))
        scan = analytics.get_latest_or_specific_scan(get_db(), requested_id)
        if not scan:
            return jsonify({"empty": True})
        data = analytics.get_analytics_for_scan(get_db(), int(scan["id"]))
        return jsonify({"empty": False, **data})
    except Exception as err:
        return jsonify({"error": str(err) or "Analytics query failed"}), 400


# =========================================================================
# 4. File Explorer, Folders & Safe Inline Open
# =========================================================================
@app.route("/api/files", methods=["GET"])
def api_list_files() -> Response | tuple[Response, int]:
    try:
        conn = get_db()
        req_scan = _parse_int(request.args.get("scanId"))
        scan = analytics.get_latest_or_specific_scan(conn, req_scan)
        if not scan:
            return jsonify({"files": [], "total": 0, "page": 1, "totalPages": 1})

        scan_id = int(scan["id"])
        search = request.args.get("search", "").strip()
        ext = request.args.get("ext", "").strip().lower()
        category = request.args.get("category", "").strip()
        min_size = _parse_float(request.args.get("minSize"))
        max_size = _parse_float(request.args.get("maxSize"))
        date_from = request.args.get("dateFrom", "").strip()
        date_to = request.args.get("dateTo", "").strip()
        duplicates_only = request.args.get("duplicatesOnly") == "true"
        sort_by_raw = request.args.get("sortBy", "size_bytes")
        sort_dir = "ASC" if request.args.get("sortDir") == "asc" else "DESC"
        page = max(1, _parse_int(request.args.get("page"), 1) or 1)
        limit = min(200, max(10, _parse_int(request.args.get("limit"), 50) or 50))
        offset = (page - 1) * limit

        allowed_sort = {
            "name": "f.name",
            "size_bytes": "f.size_bytes",
            "modified_at": "f.modified_at",
            "confidence": "f.confidence",
            "category": "COALESCE(f.user_category, f.predicted_category)",
        }
        sort_col = allowed_sort.get(sort_by_raw, "f.size_bytes")

        where_clauses = ["f.scan_id = ?", "f.is_deleted = 0"]
        params: list[Any] = [scan_id]

        if search:
            where_clauses.append("(f.name LIKE ? OR f.relative_path LIKE ?)")
            params.extend([f"%{search}%", f"%{search}%"])
        if ext:
            norm_ext = ext if ext.startswith(".") else f".{ext}"
            where_clauses.append("LOWER(f.extension) = ?")
            params.append(norm_ext)
        if category and category != "all":
            where_clauses.append("COALESCE(f.user_category, f.predicted_category) = ?")
            params.append(category)
        if min_size is not None:
            where_clauses.append("f.size_bytes >= ?")
            params.append(min_size)
        if max_size is not None:
            where_clauses.append("f.size_bytes <= ?")
            params.append(max_size)
        if date_from:
            where_clauses.append("f.modified_at >= ?")
            params.append(date_from)
        if date_to:
            where_clauses.append("f.modified_at <= ?")
            params.append(f"{date_to}T23:59:59.999Z")
        if duplicates_only:
            where_clauses.append(
                """EXISTS (
                  SELECT 1 FROM duplicates d
                  WHERE d.scan_id = f.scan_id AND d.resolved = 0
                    AND (d.duplicate_file_id = f.id OR d.original_file_id = f.id)
                )"""
            )

        folder_filter = request.args.get("folder", "").strip().strip("/")
        if folder_filter and not search:
            where_clauses.append("(f.relative_path LIKE ? AND f.relative_path NOT LIKE ?)")
            params.extend([f"{folder_filter}/%", f"{folder_filter}/%/%"])
        elif request.args.get("rootOnly") == "true" and not search:
            where_clauses.append("f.relative_path NOT LIKE '%/%'")

        where_sql = " AND ".join(where_clauses)
        count_row = conn.execute(
            f"SELECT COUNT(*) AS total FROM files f WHERE {where_sql}", tuple(params)
        ).fetchone()
        total = int(count_row["total"] or 0)

        rows = conn.execute(
            f"""
            SELECT f.*,
                   s.source_type,
                   EXISTS (
                     SELECT 1 FROM duplicates d
                     WHERE d.scan_id = f.scan_id AND d.resolved = 0
                       AND (d.duplicate_file_id = f.id OR d.original_file_id = f.id)
                   ) AS is_duplicate
            FROM files f
            JOIN scans s ON s.id = f.scan_id
            WHERE {where_sql}
            ORDER BY {sort_col} {sort_dir}
            LIMIT ? OFFSET ?
            """,
            (*params, limit, offset),
        ).fetchall()

        return jsonify(
            {
                "files": db_mod.rows_to_dicts(rows),
                "total": total,
                "page": page,
                "limit": limit,
                "totalPages": max(1, math.ceil(total / limit)),
            }
        )
    except Exception as err:
        return jsonify({"error": str(err) or "File query failed"}), 400


@app.route("/api/folders", methods=["GET"])
def api_list_folders() -> Response | tuple[Response, int]:
    try:
        conn = get_db()
        req_scan = _parse_int(request.args.get("scanId"))
        scan = analytics.get_latest_or_specific_scan(conn, req_scan)
        if not scan:
            return jsonify({"folders": [], "sourceType": None, "rootPath": None})

        rows = conn.execute(
            """
            SELECT id, relative_path, file_count, is_empty
            FROM folders
            WHERE scan_id = ? AND relative_path != ''
            ORDER BY relative_path ASC
            """,
            (scan["id"],),
        ).fetchall()
        return jsonify(
            {
                "folders": db_mod.rows_to_dicts(rows),
                "sourceType": scan["source_type"],
                "rootPath": scan["root_path"],
            }
        )
    except Exception as err:
        return jsonify({"error": str(err) or "Failed to list folders"}), 400


@app.route("/api/files/<int:file_id>/open", methods=["GET"])
def api_open_file(file_id: int) -> Response | tuple[Response, int]:
    row = get_db().execute(
        """
        SELECT f.name, f.relative_path, f.mime_type, s.source_type, s.root_path
        FROM files f
        JOIN scans s ON s.id = f.scan_id
        WHERE f.id = ? AND f.is_deleted = 0
        """,
        (file_id,),
    ).fetchone()
    if not row:
        return jsonify({"error": "File record not found."}), 404
    if row["source_type"] != "server":
        return jsonify({"error": "File was scanned via browser folder picker."}), 400
    try:
        safe_path = file_utils.resolve_safe_target(row["root_path"], row["relative_path"])
    except ValueError as err:
        return jsonify({"error": str(err)}), 403
    if not security.is_path_allowed(safe_path):
        return jsonify({"error": "Access outside authorized directories is denied."}), 403
    if not os.path.isfile(safe_path):
        return jsonify({"error": "The file no longer exists at its scanned path."}), 404

    is_download = request.args.get("download") == "true"
    resp = send_file(
        safe_path,
        mimetype=row["mime_type"] or "application/octet-stream",
        as_attachment=is_download,
        download_name=security.safe_header_filename(row["name"]),
    )
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


# =========================================================================
# 5. Duplicate Finder
# =========================================================================
@app.route("/api/duplicates", methods=["GET"])
def api_list_duplicates() -> Response | tuple[Response, int]:
    try:
        conn = get_db()
        req_scan = _parse_int(request.args.get("scanId"))
        scan = analytics.get_latest_or_specific_scan(conn, req_scan)
        if not scan:
            return jsonify({"items": [], "totalWastedBytes": 0, "methodCounts": {}})

        method = request.args.get("method", "all")
        params: list[Any] = [int(scan["id"])]
        method_filter = ""
        if method in {"exact_sha256", "perceptual_image", "text_similarity", "metadata_size"}:
            method_filter = "AND d.method = ?"
            params.append(method)

        rows = conn.execute(
            f"""
            SELECT d.id, d.group_key, d.method, d.similarity_pct, d.wasted_bytes, d.resolved,
                   orig.id AS original_id, orig.name AS original_name, orig.relative_path AS original_path,
                   orig.size_bytes AS original_size, orig.modified_at AS original_modified,
                   dup.id AS duplicate_id, dup.name AS duplicate_name, dup.relative_path AS duplicate_path,
                   dup.size_bytes AS duplicate_size, dup.modified_at AS duplicate_modified
            FROM duplicates d
            JOIN files orig ON orig.id = d.original_file_id
            JOIN files dup ON dup.id = d.duplicate_file_id
            WHERE d.scan_id = ? AND d.resolved = 0
              AND orig.is_deleted = 0 AND dup.is_deleted = 0
              {method_filter}
            ORDER BY d.similarity_pct DESC, d.wasted_bytes DESC
            """,
            tuple(params),
        ).fetchall()

        items = db_mod.rows_to_dicts(rows)
        total_wasted = sum(int(r["wasted_bytes"] or 0) for r in items)
        method_counts: dict[str, int] = {}
        for item in items:
            m = str(item["method"])
            method_counts[m] = method_counts.get(m, 0) + 1

        return jsonify(
            {
                "items": items,
                "totalWastedBytes": total_wasted,
                "methodCounts": method_counts,
            }
        )
    except Exception as err:
        return jsonify({"error": str(err) or "Duplicate lookup failed"}), 400


@app.route("/api/duplicates/rescan", methods=["POST"])
def api_rescan_duplicates() -> Response | tuple[Response, int]:
    body = _get_json_body()
    scan_id = _parse_int(body.get("scanId"))
    if not scan_id:
        return jsonify({"error": "scanId is required"}), 400
    try:
        return jsonify(duplicates.detect_duplicates_for_scan(get_db(), scan_id))
    except Exception as err:
        return jsonify({"error": str(err) or "Rescan failed"}), 400


@app.route("/api/duplicates/dismiss", methods=["POST"])
def api_dismiss_duplicate() -> Response | tuple[Response, int]:
    body = _get_json_body()
    duplicate_id = _parse_int(body.get("duplicateId"))
    if not duplicate_id:
        return jsonify({"error": "duplicateId is required"}), 400
    conn = get_db()
    with conn:
        conn.execute("UPDATE duplicates SET resolved = 1 WHERE id = ?", (duplicate_id,))
    return jsonify({"dismissed": True})


# =========================================================================
# 6. Rule-Based Smart Classification (No AI APIs)
# =========================================================================
@app.route("/api/classification/stats", methods=["GET"])
def api_classification_stats() -> Response | tuple[Response, int]:
    try:
        conn = get_db()
        req_scan = _parse_int(request.args.get("scanId"))
        scan = analytics.get_latest_or_specific_scan(conn, req_scan)
        categories = list(config.SUPPORTED_CATEGORIES)
        if not scan:
            return jsonify(
                {"files": [], "overrideCount": 0, "ruleCount": len(categories), "categories": categories}
            )

        rows = conn.execute(
            """
            SELECT id, name, relative_path, extension, size_bytes, mime_type,
                   text_snippet, text_keywords, predicted_category, confidence,
                   user_category, is_corrected
            FROM files
            WHERE scan_id = ? AND is_deleted = 0
            ORDER BY is_corrected DESC, confidence ASC, name ASC
            LIMIT 250
            """,
            (scan["id"],),
        ).fetchall()

        files = [
            {
                "id": int(r["id"]),
                "name": r["name"],
                "relative_path": r["relative_path"],
                "extension": r["extension"],
                "size_bytes": int(r["size_bytes"] or 0),
                "mime_type": r["mime_type"],
                "predicted_category": r["predicted_category"],
                "confidence": r["confidence"],
                "user_category": r["user_category"],
                "is_corrected": int(r["is_corrected"] or 0),
                "text_keywords": r["text_keywords"],
                "matched_rules": smart_classifier.explain_file(
                    name=r["name"],
                    extension=r["extension"],
                    size_bytes=int(r["size_bytes"] or 0),
                    mime_type=r["mime_type"],
                    text_snippet=r["text_snippet"],
                ),
            }
            for r in rows
        ]
        override_count = sum(1 for f in files if f["is_corrected"] == 1)

        return jsonify(
            {
                "files": files,
                "overrideCount": override_count,
                "ruleCount": len(categories),
                "categories": categories,
            }
        )
    except Exception as err:
        return jsonify({"error": str(err) or "Classification stats failed"}), 400


@app.route("/api/classification/correct", methods=["POST"])
def api_classification_correct() -> Response | tuple[Response, int]:
    body = _get_json_body()
    file_id = _parse_int(body.get("fileId"))
    category = str(body.get("category") or "")
    if not file_id:
        return jsonify({"error": "fileId is required"}), 400
    if category not in config.SUPPORTED_CATEGORIES:
        return jsonify({"error": "Invalid target category"}), 400
    try:
        result = smart_classifier.apply_category_override(
            get_db(), file_id=file_id, corrected_category=category
        )
        return jsonify(result)
    except Exception as err:
        return jsonify({"error": str(err) or "Failed to update category rule"}), 400


# =========================================================================
# 7. Smart Organizer
# =========================================================================
@app.route("/api/organize/preview", methods=["POST"])
def api_organize_preview() -> Response | tuple[Response, int]:
    body = _get_json_body()
    scan_id = _parse_int(body.get("scanId"))
    if not scan_id:
        return jsonify({"error": "scanId is required"}), 400
    try:
        result = organizer.preview_organization(
            get_db(),
            scan_id=scan_id,
            scheme=str(body.get("scheme") or "type"),
            custom_rules=body.get("customRules") if isinstance(body.get("customRules"), list) else [],
            file_ids=body.get("fileIds") if isinstance(body.get("fileIds"), list) else None,
        )
        return jsonify(result)
    except Exception as err:
        return jsonify({"error": str(err) or "Preview failed"}), 400


@app.route("/api/organize/execute", methods=["POST"])
def api_organize_execute() -> Response | tuple[Response, int]:
    body = _get_json_body()
    scan_id = _parse_int(body.get("scanId"))
    if not scan_id:
        return jsonify({"error": "scanId is required"}), 400
    try:
        result = organizer.execute_organization(
            get_db(),
            scan_id=scan_id,
            scheme=str(body.get("scheme") or "type"),
            custom_rules=body.get("customRules") if isinstance(body.get("customRules"), list) else [],
            file_ids=body.get("fileIds") if isinstance(body.get("fileIds"), list) else None,
        )
        return jsonify(result)
    except Exception as err:
        return jsonify({"error": str(err) or "Organization failed"}), 400


# =========================================================================
# 8. Bulk Renamer
# =========================================================================
@app.route("/api/rename/preview", methods=["POST"])
def api_rename_preview() -> Response | tuple[Response, int]:
    try:
        return jsonify(renamer.preview_bulk_rename(get_db(), _get_json_body()))
    except Exception as err:
        return jsonify({"error": str(err) or "Rename preview failed"}), 400


@app.route("/api/rename/execute", methods=["POST"])
def api_rename_execute() -> Response | tuple[Response, int]:
    try:
        return jsonify(renamer.execute_bulk_rename(get_db(), _get_json_body()))
    except Exception as err:
        return jsonify({"error": str(err) or "Bulk rename failed"}), 400


# =========================================================================
# 9. Smart Cleanup Assistant
# =========================================================================
@app.route("/api/cleanup/analyze", methods=["GET"])
def api_cleanup_analyze() -> Response | tuple[Response, int]:
    try:
        conn = get_db()
        req_scan = _parse_int(request.args.get("scanId"))
        scan = analytics.get_latest_or_specific_scan(conn, req_scan)
        if not scan:
            return jsonify({"empty": True})
        data = cleanup.analyze_cleanup(conn, int(scan["id"]))
        return jsonify({"empty": False, **data})
    except Exception as err:
        return jsonify({"error": str(err) or "Cleanup analysis failed"}), 400


@app.route("/api/cleanup/execute", methods=["POST"])
def api_cleanup_execute() -> Response | tuple[Response, int]:
    body = _get_json_body()
    scan_id = _parse_int(body.get("scanId"))
    if not scan_id:
        return jsonify({"error": "scanId is required"}), 400
    try:
        result = cleanup.execute_cleanup(
            get_db(),
            scan_id=scan_id,
            file_ids=body.get("fileIds") if isinstance(body.get("fileIds"), list) else None,
            empty_folder_ids=body.get("emptyFolderIds") if isinstance(body.get("emptyFolderIds"), list) else None,
            mode=str(body.get("mode") or "quarantine"),
            confirmed=bool(body.get("confirmed")),
        )
        return jsonify(result)
    except Exception as err:
        return jsonify({"error": str(err) or "Cleanup execution failed"}), 400


# =========================================================================
# 10. Recovery, Quarantine, Undo, History & Reports
# =========================================================================
@app.route("/api/recovery/items", methods=["GET"])
def api_recovery_items() -> Response | tuple[Response, int]:
    try:
        scan_id = _parse_int(request.args.get("scanId"))
        return jsonify({"items": recovery.get_quarantined_items(get_db(), scan_id)})
    except Exception as err:
        return jsonify({"error": str(err) or "Failed to load recovery items"}), 400


@app.route("/api/recovery/restore", methods=["POST"])
def api_recovery_restore() -> Response | tuple[Response, int]:
    body = _get_json_body()
    try:
        file_ids = body.get("fileIds") if isinstance(body.get("fileIds"), list) else []
        return jsonify(recovery.restore_quarantined_files(get_db(), file_ids))
    except Exception as err:
        return jsonify({"error": str(err) or "Restore failed"}), 400


@app.route("/api/recovery/purge", methods=["POST"])
def api_recovery_purge() -> Response | tuple[Response, int]:
    body = _get_json_body()
    try:
        file_ids = body.get("fileIds") if isinstance(body.get("fileIds"), list) else []
        confirmed = bool(body.get("confirmed"))
        return jsonify(recovery.purge_quarantined_files(get_db(), file_ids, confirmed))
    except Exception as err:
        return jsonify({"error": str(err) or "Purge failed"}), 400


@app.route("/api/recovery/undo/<int:operation_id>", methods=["POST"])
def api_recovery_undo(operation_id: int) -> Response | tuple[Response, int]:
    try:
        return jsonify(recovery.undo_operation(get_db(), operation_id))
    except Exception as err:
        return jsonify({"error": str(err) or "Undo failed"}), 400


@app.route("/api/history", methods=["GET"])
def api_history() -> Response:
    conn = get_db()
    scan_id = _parse_int(request.args.get("scanId"))
    if scan_id is not None:
        rows = conn.execute(
            "SELECT * FROM operations WHERE scan_id = ? OR scan_id IS NULL ORDER BY id DESC LIMIT 100",
            (scan_id,),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM operations ORDER BY id DESC LIMIT 100").fetchall()
    return jsonify({"operations": db_mod.rows_to_dicts(rows)})


@app.route("/api/reports/csv", methods=["GET"])
def api_reports_csv() -> Response | tuple[Response, int]:
    try:
        conn = get_db()
        req_scan = _parse_int(request.args.get("scanId"))
        scan = analytics.get_latest_or_specific_scan(conn, req_scan)
        if not scan:
            return jsonify({"error": "No scan data available to export"}), 404
        scan_id = int(scan["id"])
        csv_text = analytics.generate_csv_report(conn, scan_id)
        return Response(
            csv_text,
            mimetype="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="sortiify-report-scan-{scan_id}.csv"',
                "X-Content-Type-Options": "nosniff",
            },
        )
    except Exception as err:
        return jsonify({"error": str(err) or "CSV export failed"}), 400


# =========================================================================
# 11. Settings
# =========================================================================
@app.route("/api/settings", methods=["GET"])
def api_get_settings() -> Response:
    return jsonify({"settings": db_mod.get_app_settings(get_db())})


@app.route("/api/settings", methods=["PUT"])
def api_put_settings() -> Response | tuple[Response, int]:
    try:
        updated = db_mod.update_app_settings(get_db(), _get_json_body())
        return jsonify({"settings": updated})
    except Exception as err:
        return jsonify({"error": str(err) or "Failed to save settings"}), 400


# =========================================================================
# 12. Semantic Bookmark Manager (100% local indexing & search, zero AI APIs)
# =========================================================================
@app.route("/api/bookmarks/categories", methods=["GET"])
def api_bookmark_categories() -> Response:
    return jsonify({"categories": bookmarks.list_categories(get_db())})


@app.route("/api/bookmarks/categories", methods=["POST"])
def api_create_bookmark_category() -> Response | tuple[Response, int]:
    body = _get_json_body()
    try:
        category = bookmarks.create_category(get_db(), str(body.get("name", "")))
        return jsonify({"category": category}), 201
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.route("/api/bookmarks/categories/<int:category_id>", methods=["DELETE"])
def api_delete_bookmark_category(category_id: int) -> Response | tuple[Response, int]:
    try:
        return jsonify(bookmarks.delete_category(get_db(), category_id))
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.route("/api/bookmarks", methods=["GET"])
def api_list_bookmarks() -> Response | tuple[Response, int]:
    try:
        result = bookmarks.list_and_search(
            get_db(),
            query=request.args.get("q"),
            category=request.args.get("category"),
            tag=request.args.get("tag"),
            favorites_only=request.args.get("favoritesOnly") == "true",
            sort_by=request.args.get("sortBy"),
        )
        return jsonify(result)
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.route("/api/bookmarks", methods=["POST"])
def api_create_bookmark() -> Response | tuple[Response, int]:
    body = _get_json_body()
    file_id = None
    if body.get("fileId") is not None and body.get("fileId") != "":
        file_id = _parse_int(body.get("fileId"))
        if file_id is None:
            return jsonify({"error": "Invalid fileId."}), 400
    try:
        result = bookmarks.create_bookmark(
            get_db(),
            file_id=file_id,
            file_path=body.get("filePath") if isinstance(body.get("filePath"), str) else None,
            title=body.get("title") if isinstance(body.get("title"), str) else None,
            description=body.get("description") if isinstance(body.get("description"), str) else None,
            tags=body.get("tags"),
            category=body.get("category") if isinstance(body.get("category"), str) else None,
            notes=body.get("notes") if isinstance(body.get("notes"), str) else None,
            is_favorite=bool(body.get("isFavorite")),
        )
        return jsonify(result), 201
    except bookmarks.DuplicateBookmarkError as err:
        return jsonify({"error": str(err)}), 409
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.route("/api/bookmarks/<int:bookmark_id>", methods=["PUT"])
def api_update_bookmark(bookmark_id: int) -> Response | tuple[Response, int]:
    try:
        updated = bookmarks.update_bookmark(get_db(), bookmark_id, _get_json_body())
        return jsonify({"bookmark": updated})
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.route("/api/bookmarks/<int:bookmark_id>", methods=["DELETE"])
def api_delete_bookmark(bookmark_id: int) -> Response | tuple[Response, int]:
    try:
        return jsonify(bookmarks.delete_bookmark(get_db(), bookmark_id))
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.route("/api/bookmarks/<int:bookmark_id>/access", methods=["POST"])
def api_access_bookmark(bookmark_id: int) -> Response | tuple[Response, int]:
    try:
        return jsonify({"bookmark": bookmarks.mark_accessed(get_db(), bookmark_id)})
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


@app.route("/api/bookmarks/<int:bookmark_id>/open", methods=["GET"])
def api_open_bookmark(bookmark_id: int) -> Response | tuple[Response, int]:
    try:
        target, file_name, mime = bookmarks.get_safe_openable_file(get_db(), bookmark_id)
        is_download = request.args.get("download") == "true"
        resp = send_file(
            target,
            mimetype=mime,
            as_attachment=is_download,
            download_name=security.safe_header_filename(file_name),
        )
        resp.headers["X-Content-Type-Options"] = "nosniff"
        return resp
    except ValueError as err:
        return jsonify({"error": str(err)}), 400


# =========================================================================
# JSON 404 Fallback for Unknown /api/* Routes & Optional dist/ SPA Serving
# =========================================================================
@app.route("/api/<path:_subpath>", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def api_not_found(_subpath: str) -> tuple[Response, int]:
    return jsonify({"error": "API endpoint not found"}), 404


@app.route("/", defaults={"asset_path": ""})
@app.route("/<path:asset_path>")
def serve_spa(asset_path: str) -> Response | tuple[Response, int]:
    if asset_path.startswith("api/"):
        return jsonify({"error": "API endpoint not found"}), 404
    dist_dir = config.DIST_DIR
    if not dist_dir.is_dir():
        return (
            jsonify(
                {
                    "ok": True,
                    "backend": "flask",
                    "message": "Sortiify Python/Flask API is running. Run `npm run build` to serve the web UI from Flask.",
                }
            ),
            200,
        )
    candidate = (dist_dir / asset_path).resolve()
    try:
        candidate.relative_to(dist_dir.resolve())
    except ValueError:
        return jsonify({"error": "Forbidden"}), 403
    if asset_path and candidate.is_file():
        return send_from_directory(str(dist_dir), asset_path)
    return send_from_directory(str(dist_dir), "index.html")


if __name__ == "__main__":
    db_mod.get_connection(config.DB_PATH).close()
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    print(f"Sortiify Python/Flask backend listening on http://{host}:{port}")
    app.run(host=host, port=port, debug=False, threaded=True)
