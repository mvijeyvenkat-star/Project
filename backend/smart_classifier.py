"""
Rule-based Smart Classification engine for Sortiify (100% offline, zero AI APIs).
Scores extensions, MIME metadata, filename keywords, content keywords, and size hints.
"""

from __future__ import annotations

import json
import re
import sqlite3
from typing import Any

import config
import db as db_mod

CLASSIFICATION_RULES: tuple[dict[str, Any], ...] = (
    {
        "category": "Documents",
        "extensions": {
            ".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt", ".md",
            ".xlsx", ".xls", ".pptx", ".ppt", ".epub", ".pages", ".numbers", ".key",
        },
        "mime_prefixes": (
            "application/pdf", "application/msword",
            "application/vnd.openxmlformats", "text/plain", "text/markdown",
        ),
        "name_keywords": (
            "report", "invoice", "receipt", "contract", "agreement", "resume", "cv",
            "proposal", "thesis", "assignment", "notes", "summary", "syllabus", "lecture",
            "manual", "guide", "handbook", "minutes", "budget", "statement", "bill",
            "essay", "letter", "specification", "readme", "changelog", "certificate",
            "presentation", "slides", "deck", "homework", "exam", "chapter",
        ),
        "content_keywords": (
            "table of contents", "abstract", "introduction", "conclusion", "invoice",
            "total amount", "signature", "dear", "agreement", "quarter", "summary",
            "objective", "methodology", "references", "assignment", "university",
        ),
        "typical_size_hint": None,
    },
    {
        "category": "Images",
        "extensions": {
            ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg",
            ".heic", ".heif", ".tiff", ".tif", ".ico", ".raw", ".psd",
        },
        "mime_prefixes": ("image/",),
        "name_keywords": (
            "img", "dsc", "photo", "pic", "picture", "screenshot", "wallpaper",
            "banner", "cover", "logo", "icon", "avatar", "thumbnail", "diagram",
            "chart", "mockup", "wireframe", "scan", "portrait", "selfie", "camera",
        ),
        "content_keywords": (),
        "typical_size_hint": None,
    },
    {
        "category": "Videos",
        "extensions": {
            ".mp4", ".mkv", ".mov", ".avi", ".webm", ".wmv", ".flv", ".m4v", ".mpeg", ".mpg",
        },
        "mime_prefixes": ("video/",),
        "name_keywords": (
            "video", "movie", "clip", "recording", "screencast", "tutorial",
            "footage", "reel", "episode", "stream", "webinar", "demo", "vlog",
        ),
        "content_keywords": (),
        "typical_size_hint": "large",
    },
    {
        "category": "Audio",
        "extensions": {
            ".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".wma", ".opus", ".aiff", ".mid",
        },
        "mime_prefixes": ("audio/",),
        "name_keywords": (
            "audio", "song", "track", "music", "podcast", "voice", "memo",
            "sound", "recording", "beat", "mix", "master", "ringtone", "lecture_audio",
        ),
        "content_keywords": (),
        "typical_size_hint": None,
    },
    {
        "category": "Archives",
        "extensions": {
            ".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".tgz", ".iso", ".cab",
        },
        "mime_prefixes": (
            "application/zip", "application/x-tar", "application/gzip",
            "application/x-rar", "application/x-7z",
        ),
        "name_keywords": (
            "archive", "backup", "bundle", "export", "release", "compressed",
            "snapshot", "package", "dist", "dump", "pack",
        ),
        "content_keywords": (),
        "typical_size_hint": None,
    },
    {
        "category": "Code & Data",
        "extensions": {
            ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".ipynb", ".java",
            ".c", ".cpp", ".h", ".hpp", ".cs", ".go", ".rs", ".rb", ".php", ".swift",
            ".kt", ".sql", ".json", ".xml", ".yaml", ".yml", ".toml", ".ini", ".csv",
            ".tsv", ".html", ".css", ".scss", ".sh", ".ps1", ".bat", ".r",
        },
        "mime_prefixes": (
            "text/javascript", "application/json", "text/csv",
            "text/html", "text/css", "text/xml",
        ),
        "name_keywords": (
            "config", "schema", "index", "app", "server", "client", "model", "route",
            "service", "utils", "helper", "dataset", "metrics", "analytics", "script",
            "query", "migration", "manifest", "package", "tsconfig", "vite", "dockerfile",
        ),
        "content_keywords": (
            "import ", "export ", "function ", "def ", "class ", "select ", "create table",
            "return ", "const ", "async ", "interface ", "<!doctype html", "margin:", "padding:",
        ),
        "typical_size_hint": None,
    },
    {
        "category": "Installers & Temp",
        "extensions": {
            ".tmp", ".temp", ".bak", ".swp", ".swo", ".crdownload", ".part", ".dmp",
            ".cache", ".log", ".old", ".exe", ".msi", ".dmg", ".pkg", ".deb", ".rpm", ".appimage",
        },
        "mime_prefixes": (
            "application/x-msdownload", "application/x-debian-package",
            "application/x-apple-diskimage",
        ),
        "name_keywords": (
            "setup", "install", "installer", "updater", "wizard", "temp", "tmp",
            "cache", "autosave", "scratch", "debug", "crash", "thumbs", "desktop",
        ),
        "content_keywords": (
            "traceback", "exception", "stack trace", "stdout", "stderr", "error:",
        ),
        "typical_size_hint": None,
    },
)


def _tokenize(text: str) -> list[str]:
    spaced = re.sub(r"([a-z])([A-Z])", r"\1 \2", text or "")
    cleaned = re.sub(r"[^a-z0-9]+", " ", spaced.lower())
    return [tok for tok in cleaned.split() if len(tok) >= 2]


def get_size_bucket(size_bytes: int) -> str:
    if size_bytes < 64 * 1024:
        return "tiny"
    if size_bytes < 2 * 1024 * 1024:
        return "small"
    if size_bytes < 50 * 1024 * 1024:
        return "medium"
    return "large"


def classify(
    *,
    name: str,
    extension: str,
    size_bytes: int,
    mime_type: str | None = None,
    text_snippet: str | None = None,
) -> dict[str, Any]:
    ext = (extension or "").lower()
    mime = (mime_type or "").lower()
    name_lower = (name or "").lower()
    name_tokens = set(_tokenize(name))
    snippet_lower = (text_snippet or "").lower()[:4000]
    size_bucket = get_size_bucket(int(size_bytes or 0))

    best_category = "Documents"
    best_score = -1
    best_signals: list[str] = []

    for rule in CLASSIFICATION_RULES:
        score = 0
        signals: list[str] = []

        if ext and ext in rule["extensions"]:
            score += 55
            signals.append(f"Extension {ext}")

        if mime and any(mime.startswith(p) for p in rule["mime_prefixes"]):
            score += 22
            signals.append(f"MIME {mime.split(';')[0]}")

        matched_name_kw: list[str] = []
        for kw in rule["name_keywords"]:
            if kw in name_tokens or (len(kw) >= 4 and kw in name_lower):
                matched_name_kw.append(kw)
                if len(matched_name_kw) >= 3:
                    break
        if matched_name_kw:
            score += len(matched_name_kw) * 10
            signals.append(f'Name keyword "{", ".join(matched_name_kw[:2])}"')

        if snippet_lower and rule["content_keywords"]:
            matched_content_kw: list[str] = []
            for kw in rule["content_keywords"]:
                if kw in snippet_lower:
                    matched_content_kw.append(kw.strip())
                    if len(matched_content_kw) >= 3:
                        break
            if matched_content_kw:
                score += len(matched_content_kw) * 9
                signals.append(f'Content match "{matched_content_kw[0]}"')

        if rule["typical_size_hint"] == "large" and size_bucket == "large":
            score += 6
            signals.append(f"Size {size_bucket}")

        if score > best_score:
            best_score = score
            best_category = rule["category"]
            best_signals = signals

    if (
        name_lower.startswith("~$")
        or name_lower.endswith("~")
        or name_lower in {".ds_store", "thumbs.db"}
    ):
        best_category = "Installers & Temp"
        best_score = max(best_score, 92)
        best_signals = ["Temporary filename pattern"]

    if best_score <= 0:
        fallback = "Archives" if size_bucket == "large" else "Documents"
        return {
            "category": fallback,
            "confidence": 45.0,
            "signals": [f"Fallback rule ({size_bucket} file)"],
        }

    confidence = round(min(99.0, max(48.0, 42.0 + best_score * 0.62)), 1)
    return {
        "category": best_category,
        "confidence": confidence,
        "signals": best_signals or [f"Size {size_bucket}"],
    }


def explain_file(
    *,
    name: str,
    extension: str,
    size_bytes: int,
    mime_type: str | None = None,
    text_snippet: str | None = None,
) -> list[str]:
    return classify(
        name=name,
        extension=extension,
        size_bytes=size_bytes,
        mime_type=mime_type,
        text_snippet=text_snippet,
    )["signals"]


def apply_category_override(
    conn: sqlite3.Connection,
    *,
    file_id: int,
    corrected_category: str,
) -> dict[str, int]:
    if corrected_category not in config.SUPPORTED_CATEGORIES:
        raise ValueError("Invalid target category.")

    row = conn.execute(
        "SELECT id, scan_id, name, extension, size_bytes, predicted_category FROM files WHERE id = ?",
        (file_id,),
    ).fetchone()
    if not row:
        raise ValueError("File record not found.")

    now = db_mod.now_iso()
    ext = (row["extension"] or "").lower()

    with conn:
        conn.execute(
            "UPDATE files SET user_category = ?, is_corrected = 1, confidence = 100 WHERE id = ?",
            (corrected_category, row["id"]),
        )
        if ext:
            conn.execute(
                """
                INSERT INTO operations
                  (scan_id, op_type, description, affected_count, bytes_affected, status, details_json, created_at)
                VALUES (?, 'classify_rule', ?, 1, ?, 'completed', ?, ?)
                """,
                (
                    row["scan_id"],
                    f'Updated classification for "{row["name"]}" from {row["predicted_category"]} to {corrected_category}',
                    row["size_bytes"],
                    json.dumps(
                        {
                            "fileId": row["id"],
                            "from": row["predicted_category"],
                            "to": corrected_category,
                            "ruleType": "manual_override",
                        }
                    ),
                    now,
                ),
            )

    reevaluated = 0
    if ext:
        with conn:
            cur = conn.execute(
                """
                UPDATE files
                SET predicted_category = ?, confidence = 90
                WHERE scan_id = ? AND LOWER(extension) = ? AND is_corrected = 0 AND is_deleted = 0
                """,
                (corrected_category, row["scan_id"], ext),
            )
            reevaluated = cur.rowcount

    return {"updatedFileId": int(row["id"]), "reevaluatedCount": int(reevaluated)}
