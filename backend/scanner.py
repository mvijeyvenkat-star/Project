"""
Filesystem & browser folder scanner for Sortiify's Python/Flask backend.
Uses SHA-256 hashing, optional Pillow dHash perceptual hashing, and local
PDF/DOCX/text extraction (via file_utils).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import config
import db as db_mod
import duplicates
import file_utils
import security
import smart_classifier

try:
    from PIL import Image
except ImportError:
    Image = None

IMAGE_EXTENSIONS: frozenset[str] = frozenset(
    {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".tiff", ".tif"}
)

MIME_MAP: dict[str, str] = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".csv": "text/csv",
    ".json": "application/json",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".mp4": "video/mp4",
    ".mkv": "video/x-matroska",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".zip": "application/zip",
    ".tar": "application/x-tar",
    ".gz": "application/gzip",
    ".ts": "text/typescript",
    ".tsx": "text/typescript",
    ".js": "text/javascript",
    ".py": "text/x-python",
    ".html": "text/html",
    ".css": "text/css",
}

STOP_WORDS: frozenset[str] = frozenset(
    {
        "the", "and", "for", "are", "but", "not", "you", "all", "can", "had",
        "her", "was", "one", "our", "out", "has", "have", "been", "from", "that",
        "this", "with", "they", "will", "what", "when", "where", "which", "their",
        "about", "there", "would", "could", "should", "into", "than", "then",
        "also", "more", "some", "such", "only", "other", "very", "just", "over",
    }
)

_active_scans_lock = threading.Lock()
_active_server_scans: set[str] = set()


def guess_mime_type(ext: str) -> str:
    return MIME_MAP.get((ext or "").lower(), "application/octet-stream")


def get_extension_lower(file_name: str) -> str:
    return Path(file_name or "").suffix.lower()


def extract_keywords_from_text(text: str) -> list[str]:
    if not text:
        return []
    words = [
        w
        for w in re.sub(r"[^a-z0-9\s]", " ", text.lower()).split()
        if 3 <= len(w) <= 24 and w not in STOP_WORDS
    ]
    counts: dict[str, int] = {}
    for w in words:
        counts[w] = counts.get(w, 0) + 1
    return [w for w, _ in sorted(counts.items(), key=lambda kv: kv[1], reverse=True)[: config.MAX_KEYWORDS_COUNT]]


def compute_file_sha256(file_path: str) -> str | None:
    try:
        h = hashlib.sha256()
        with open(file_path, "rb") as f:
            for chunk in iter(lambda: f.read(65536), b""):
                h.update(chunk)
        return h.hexdigest()
    except OSError:
        return None


def compute_image_dhash(file_path: str) -> str | None:
    if Image is None:
        return None
    try:
        with Image.open(file_path) as img:
            gray = img.convert("L").resize((9, 8))
            pixels = list(gray.getdata())
        bits = []
        for y in range(8):
            row_start = y * 9
            for x in range(8):
                bits.append("1" if pixels[row_start + x] > pixels[row_start + x + 1] else "0")
        return f"{int(''.join(bits), 2):016x}"
    except Exception:
        return None


def _iso_from_ts(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def list_safe_directory_entries(requested_path: str | None = None) -> dict[str, Any]:
    base_roots = config.get_safe_server_base_roots()
    workspace = os.path.realpath(str(config.BASE_DIR))

    roots = [
        {
            "label": "Workspace Root" if r == workspace else (os.path.basename(r) or r),
            "path": r,
        }
        for r in base_roots
        if os.path.isdir(r) and not security.is_system_critical_path(r)
    ]

    target = (
        security.validate_user_selected_directory(requested_path)
        if requested_path
        else workspace
    )

    if not os.path.isdir(target):
        raise ValueError("Selected path is not a readable directory.")

    parent_candidate = os.path.dirname(target)
    parent_path = (
        parent_candidate
        if parent_candidate != target and not security.is_system_critical_path(parent_candidate)
        else None
    )

    directories: list[dict[str, str]] = []
    try:
        with os.scandir(target) as entries:
            for entry in entries:
                if (
                    entry.is_dir(follow_symlinks=False)
                    and not entry.name.startswith(".")
                    and entry.name != "node_modules"
                    and not security.is_system_critical_path(entry.path)
                ):
                    directories.append({"name": entry.name, "path": entry.path})
    except OSError as err:
        raise ValueError(f"Unable to read directory: {err}") from err

    directories.sort(key=lambda d: d["name"].lower())
    return {
        "currentPath": target,
        "parentPath": parent_path,
        "roots": roots,
        "directories": directories,
    }


def _run_server_scan_background(scan_id: int, root_dir: str, db_path: str | None) -> None:
    conn = db_mod.get_connection(db_path)
    try:
        settings = db_mod.get_app_settings(conn)
        exclude_hidden = bool(settings.get("exclude_hidden_files", True))

        discovered_files: list[dict[str, Any]] = []
        discovered_folders: list[dict[str, Any]] = []

        def walk(current_dir: str) -> None:
            try:
                entries = list(os.scandir(current_dir))
            except OSError:
                return

            direct_files = 0
            direct_subdirs = 0

            for entry in entries:
                name = entry.name
                if name == config.QUARANTINE_FOLDER_NAME or name in {"node_modules", ".git"}:
                    continue
                if exclude_hidden and name.startswith("."):
                    continue
                full = entry.path
                if security.is_system_critical_path(full):
                    continue
                try:
                    if entry.is_dir(follow_symlinks=False):
                        direct_subdirs += 1
                        walk(full)
                    elif entry.is_file(follow_symlinks=False):
                        st = entry.stat(follow_symlinks=False)
                        direct_files += 1
                        rel = os.path.relpath(full, root_dir).replace("\\", "/")
                        discovered_files.append(
                            {"full_path": full, "relative_path": rel, "name": name, "stat": st}
                        )
                except OSError:
                    continue

            if current_dir != root_dir:
                rel_folder = os.path.relpath(current_dir, root_dir).replace("\\", "/")
                discovered_folders.append(
                    {
                        "full_path": current_dir,
                        "relative_path": rel_folder,
                        "file_count": direct_files,
                        "is_empty": 1 if (direct_files == 0 and direct_subdirs == 0) else 0,
                    }
                )

        walk(root_dir)

        total_files = len(discovered_files)
        total_folders = len(discovered_folders)
        total_size = sum(item["stat"].st_size for item in discovered_files)

        with conn:
            conn.execute(
                "UPDATE scans SET total_files = ?, total_folders = ?, total_size = ? WHERE id = ?",
                (total_files, total_folders, total_size, scan_id),
            )
            if discovered_folders:
                conn.executemany(
                    "INSERT INTO folders (scan_id, path, relative_path, file_count, is_empty) VALUES (?, ?, ?, ?, ?)",
                    [
                        (scan_id, f["full_path"], f["relative_path"], f["file_count"], f["is_empty"])
                        for f in discovered_folders
                    ],
                )

        batch_size = 20
        for i in range(0, total_files, batch_size):
            batch = discovered_files[i : i + batch_size]
            rows: list[tuple[Any, ...]] = []
            for item in batch:
                st = item["stat"]
                ext = get_extension_lower(item["name"])
                mime_type = guess_mime_type(ext)
                sha256 = (
                    compute_file_sha256(item["full_path"])
                    if st.st_size <= config.MAX_HASH_FILE_SIZE_BYTES
                    else None
                )
                phash = (
                    compute_image_dhash(item["full_path"])
                    if ext in IMAGE_EXTENSIONS and st.st_size <= config.MAX_EXTRACT_FILE_SIZE_BYTES
                    else None
                )
                snippet: str | None = None
                if 0 < st.st_size <= config.MAX_EXTRACT_FILE_SIZE_BYTES:
                    extracted = file_utils.extract_document_text(
                        item["full_path"], config.MAX_TEXT_SNIPPET_LENGTH
                    )
                    snippet = extracted.strip() or None
                keywords = ",".join(extract_keywords_from_text(snippet)) if snippet else None
                classification = smart_classifier.classify(
                    name=item["name"],
                    extension=ext,
                    size_bytes=st.st_size,
                    mime_type=mime_type,
                    text_snippet=snippet,
                )
                mod_iso = _iso_from_ts(st.st_mtime)
                created_iso = _iso_from_ts(getattr(st, "st_birthtime", st.st_ctime))
                acc_iso = _iso_from_ts(st.st_atime)
                rows.append(
                    (
                        scan_id,
                        item["name"],
                        item["full_path"],
                        item["relative_path"],
                        ext,
                        st.st_size,
                        mime_type,
                        mod_iso,
                        created_iso,
                        acc_iso,
                        sha256,
                        phash,
                        snippet,
                        keywords,
                        classification["category"],
                        classification["confidence"],
                        1 if security.is_temp_file(item["name"], ext) else 0,
                    )
                )

            processed = min(i + len(batch), total_files)
            with conn:
                conn.executemany(
                    """
                    INSERT INTO files (
                      scan_id, name, path, relative_path, extension, size_bytes, mime_type,
                      modified_at, created_at, accessed_at, sha256_hash, perceptual_hash,
                      text_snippet, text_keywords, predicted_category, confidence, is_temp
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
                conn.execute(
                    "UPDATE scans SET processed_files = ?, current_file = ? WHERE id = ?",
                    (processed, batch[-1]["relative_path"] if batch else None, scan_id),
                )

        dup_summary = duplicates.detect_duplicates_for_scan(conn, scan_id)
        completed_at = db_mod.now_iso()

        with conn:
            conn.execute(
                """
                UPDATE scans
                SET status = 'completed', processed_files = ?, current_file = NULL, completed_at = ?
                WHERE id = ?
                """,
                (total_files, completed_at, scan_id),
            )
            conn.execute(
                """
                INSERT INTO operations
                  (scan_id, op_type, description, affected_count, bytes_affected, status, details_json, created_at)
                VALUES (?, 'scan', ?, ?, ?, 'completed', ?, ?)
                """,
                (
                    scan_id,
                    f'Scanned server directory "{root_dir}" ({total_files} files, {dup_summary["totalPairs"]} duplicate pairs detected)',
                    total_files,
                    total_size,
                    json.dumps(dup_summary),
                    completed_at,
                ),
            )
    except Exception as err:
        with conn:
            conn.execute(
                "UPDATE scans SET status = 'failed', error_message = ?, completed_at = ? WHERE id = ?",
                (str(err) or "Unknown scan error", db_mod.now_iso(), scan_id),
            )
    finally:
        conn.close()
        with _active_scans_lock:
            _active_server_scans.discard(root_dir)


def start_server_scan(
    conn: sqlite3.Connection,
    dir_path: str,
    *,
    db_path: str | None = None,
    sync: bool = False,
) -> dict[str, Any]:
    resolved = security.validate_user_selected_directory(dir_path)
    if not os.path.isdir(resolved):
        raise ValueError("Selected directory does not exist.")

    with _active_scans_lock:
        if resolved in _active_server_scans:
            raise ValueError("A scan is already running for this directory.")
        running = conn.execute(
            "SELECT id FROM scans WHERE root_path = ? AND status = 'running'",
            (resolved,),
        ).fetchone()
        if running:
            raise ValueError("A scan is already running for this directory.")
        _active_server_scans.add(resolved)

    try:
        now = db_mod.now_iso()
        with conn:
            cur = conn.execute(
                """
                INSERT INTO scans
                  (source_type, root_path, status, total_files, total_folders, total_size, processed_files, started_at)
                VALUES ('server', ?, 'running', 0, 0, 0, 0, ?)
                """,
                (resolved, now),
            )
            scan_id = int(cur.lastrowid)
    except Exception:
        with _active_scans_lock:
            _active_server_scans.discard(resolved)
        raise

    if sync:
        _run_server_scan_background(scan_id, resolved, db_path)
    else:
        thread = threading.Thread(
            target=_run_server_scan_background,
            args=(scan_id, resolved, db_path),
            daemon=True,
        )
        thread.start()

    row = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    return dict(row) if row else {}


def start_browser_scan(
    conn: sqlite3.Connection, *, root_name: str, total_files: int
) -> dict[str, Any]:
    clean_root = security.sanitize_relative_path(root_name) or "Selected Folder"
    now = db_mod.now_iso()
    with conn:
        cur = conn.execute(
            """
            INSERT INTO scans
              (source_type, root_path, status, total_files, total_folders, total_size, processed_files, started_at)
            VALUES ('browser', ?, 'running', ?, 0, 0, 0, ?)
            """,
            (clean_root, max(0, int(total_files or 0)), now),
        )
        scan_id = int(cur.lastrowid)
    row = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    return dict(row) if row else {}


def ingest_browser_batch(
    conn: sqlite3.Connection, scan_id: int, files: list[dict[str, Any]]
) -> dict[str, int]:
    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan session not found.")
    if scan["status"] != "running":
        raise ValueError("Scan session is no longer active.")

    rows: list[tuple[Any, ...]] = []
    batch_bytes = 0
    for f in files:
        name = str(f.get("name") or "file")
        safe_rel = security.sanitize_relative_path(str(f.get("relativePath") or name))
        size_bytes = max(0, int(f.get("sizeBytes") or 0))
        ext = get_extension_lower(name)
        mime_type = str(f.get("mimeType") or guess_mime_type(ext))
        modified_at = str(f.get("modifiedAt") or db_mod.now_iso())
        raw_snippet = f.get("textSnippet")
        snippet = str(raw_snippet)[: config.MAX_TEXT_SNIPPET_LENGTH] if raw_snippet else None
        keywords = ",".join(extract_keywords_from_text(snippet)) if snippet else None
        classification = smart_classifier.classify(
            name=name,
            extension=ext,
            size_bytes=size_bytes,
            mime_type=mime_type,
            text_snippet=snippet,
        )
        rows.append(
            (
                scan_id,
                name,
                safe_rel,
                safe_rel,
                ext,
                size_bytes,
                mime_type,
                modified_at,
                modified_at,
                modified_at,
                f.get("sha256Hash"),
                f.get("perceptualHash"),
                snippet,
                keywords,
                classification["category"],
                classification["confidence"],
                1 if security.is_temp_file(name, ext) else 0,
            )
        )
        batch_bytes += size_bytes

    last_file = str(files[-1].get("relativePath") or "") if files else None
    with conn:
        conn.executemany(
            """
            INSERT INTO files (
              scan_id, name, path, relative_path, extension, size_bytes, mime_type,
              modified_at, created_at, accessed_at, sha256_hash, perceptual_hash,
              text_snippet, text_keywords, predicted_category, confidence, is_temp
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
        conn.execute(
            """
            UPDATE scans
            SET processed_files = processed_files + ?,
                total_size = total_size + ?,
                current_file = ?
            WHERE id = ?
            """,
            (len(files), batch_bytes, last_file, scan_id),
        )

    updated = conn.execute("SELECT processed_files FROM scans WHERE id = ?", (scan_id,)).fetchone()
    return {"processedFiles": int(updated["processed_files"]) if updated else 0}


def finalize_browser_scan(conn: sqlite3.Connection, scan_id: int) -> dict[str, Any]:
    scan = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
    if not scan:
        raise ValueError("Scan session not found.")

    rel_rows = conn.execute("SELECT relative_path FROM files WHERE scan_id = ?", (scan_id,)).fetchall()
    folder_counts: dict[str, int] = {}
    for row in rel_rows:
        parts = str(row["relative_path"]).split("/")
        if len(parts) <= 1:
            continue
        for i in range(1, len(parts)):
            folder_rel = "/".join(parts[:i])
            folder_counts.setdefault(folder_rel, 0)
            if i == len(parts) - 1:
                folder_counts[folder_rel] += 1

    with conn:
        conn.execute("DELETE FROM folders WHERE scan_id = ?", (scan_id,))
        if folder_counts:
            conn.executemany(
                "INSERT INTO folders (scan_id, path, relative_path, file_count, is_empty) VALUES (?, ?, ?, ?, 0)",
                [(scan_id, rel, rel, cnt) for rel, cnt in folder_counts.items()],
            )

    dup_summary = duplicates.detect_duplicates_for_scan(conn, scan_id)
    completed_at = db_mod.now_iso()

    with conn:
        conn.execute(
            """
            UPDATE scans
            SET status = 'completed',
                total_files = processed_files,
                total_folders = ?,
                current_file = NULL,
                completed_at = ?
            WHERE id = ?
            """,
            (len(folder_counts), completed_at, scan_id),
        )
        finalized_row = conn.execute("SELECT * FROM scans WHERE id = ?", (scan_id,)).fetchone()
        finalized = dict(finalized_row)
        conn.execute(
            """
            INSERT INTO operations
              (scan_id, op_type, description, affected_count, bytes_affected, status, details_json, created_at)
            VALUES (?, 'scan', ?, ?, ?, 'completed', ?, ?)
            """,
            (
                scan_id,
                f'Scanned computer folder "{finalized["root_path"]}" ({finalized["total_files"]} files, {dup_summary["totalPairs"]} duplicate pairs detected)',
                finalized["total_files"],
                finalized["total_size"],
                json.dumps(dup_summary),
                completed_at,
            ),
        )

    return {"scan": finalized, "duplicates": dup_summary}
