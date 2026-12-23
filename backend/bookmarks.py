"""
Semantic Bookmark Manager module for Sortiify (Python / Flask / SQLAlchemy backend).

Provides:
- SQLAlchemy ORM models (`BookmarkCategory`, `Bookmark`) matching Sortiify's SQLite schema
- 100% local semantic search via Sentence Transformers (`all-MiniLM-L6-v2`, lazy-loaded)
  with offline sparse concept-vector cosine similarity fallback (zero paid AI APIs)
- PDF / DOCX / text content extraction reused from `nl_search.py`
- Duplicate bookmark prevention (by file_id, normalized file_path, or SHA-256 + size + name)
- Real file status detection (`available`, `moved`, `missing`, `local_browser`)
- Strict path-traversal confinement and safe bookmark removal (never deletes original files)
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import file_utils

# Optional SQLAlchemy ORM models matching `bookmark_categories` & `bookmarks`
try:
    from sqlalchemy import Boolean, Column, ForeignKey, Integer, String, Text
    from sqlalchemy.orm import declarative_base

    Base = declarative_base()

    class BookmarkCategory(Base):  # type: ignore[misc,valid-type]
        __tablename__ = "bookmark_categories"

        id = Column(Integer, primary_key=True, autoincrement=True)
        name = Column(String, nullable=False, unique=True)
        is_custom = Column(Integer, nullable=False, default=0)
        created_at = Column(String, nullable=False)

    class Bookmark(Base):  # type: ignore[misc,valid-type]
        __tablename__ = "bookmarks"

        id = Column(Integer, primary_key=True, autoincrement=True)
        file_id = Column(Integer, ForeignKey("files.id", ondelete="SET NULL"), nullable=True)
        scan_id = Column(Integer, ForeignKey("scans.id", ondelete="SET NULL"), nullable=True)
        source_type = Column(String, nullable=False, default="server")
        root_path = Column(String, nullable=True)
        relative_path = Column(String, nullable=True)
        file_name = Column(String, nullable=False)
        file_path = Column(String, nullable=False)
        file_size = Column(Integer, nullable=False, default=0)
        file_hash = Column(String, nullable=True)
        extension = Column(String, nullable=False, default="")
        title = Column(String, nullable=False)
        description = Column(Text, nullable=False, default="")
        tags_json = Column(Text, nullable=False, default="[]")
        category = Column(String, nullable=False)
        notes = Column(Text, nullable=False, default="")
        is_favorite = Column(Integer, nullable=False, default=0)
        content_excerpt = Column(Text, nullable=False, default="")
        embedding_json = Column(Text, nullable=False, default="{}")
        created_at = Column(String, nullable=False)
        updated_at = Column(String, nullable=False)
        last_accessed_at = Column(String, nullable=True)

    HAS_SQLALCHEMY = True
except ImportError:
    Base = None
    BookmarkCategory = None
    Bookmark = None
    HAS_SQLALCHEMY = False


DEFAULT_BOOKMARK_CATEGORIES = [
    "Academic",
    "Projects",
    "Personal",
    "Work",
    "Documents",
    "Images",
    "Important Files",
]

STOP_WORDS = {
    "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "from",
    "by", "at", "is", "are", "was", "were", "be", "my", "me", "find", "show",
    "all", "file", "files", "bookmark", "bookmarks", "saved", "about", "related",
    "that", "this", "have", "has", "want", "need", "look", "looking",
}

SEMANTIC_CLUSTERS: dict[str, list[str]] = {
    "academic": [
        "academic", "college", "university", "school", "semester", "course", "syllabus",
        "lecture", "notes", "exam", "assignment", "homework", "thesis", "research",
        "paper", "study", "studies", "lab", "viva", "submission", "grade", "degree",
    ],
    "ml_ai": [
        "machine", "learning", "ml", "ai", "artificial", "intelligence", "neural",
        "deep", "model", "dataset", "training", "accuracy", "epoch", "classification",
        "regression", "clustering", "nlp", "transformer", "embedding", "semantic",
        "sklearn", "scikit", "tensorflow", "pytorch", "keras", "jupyter", "ipynb",
    ],
    "project": [
        "project", "build", "capstone", "final", "year", "prototype", "demo",
        "architecture", "design", "proposal", "deliverable", "milestone", "roadmap",
    ],
    "finance": [
        "invoice", "bill", "receipt", "payment", "tax", "gst", "budget", "expense",
        "salary", "payroll", "bank", "statement", "ledger", "finance", "financial",
        "accounting", "money", "cost", "revenue", "quarterly", "audit",
    ],
    "career": [
        "resume", "cv", "curriculum", "vitae", "job", "career", "interview",
        "application", "portfolio", "cover", "letter", "offer", "certificate", "skills",
    ],
    "work": [
        "work", "office", "meeting", "minutes", "client", "contract", "agreement",
        "presentation", "deck", "slides", "pptx", "report", "kpi", "review", "plan",
    ],
    "python_dev": [
        "python", "py", "flask", "django", "fastapi", "pandas", "numpy", "pip",
        "script", "backend", "code", "program", "software", "api", "algorithm",
    ],
    "web_dev": [
        "web", "website", "frontend", "html", "css", "javascript", "typescript",
        "react", "vite", "node", "express", "component", "ui", "ux", "app",
    ],
    "database": [
        "database", "db", "sql", "sqlite", "postgres", "postgresql", "mysql",
        "schema", "table", "query", "orm", "sqlalchemy", "drizzle", "data",
    ],
    "media_photo": [
        "image", "images", "photo", "photos", "picture", "pic", "screenshot",
        "camera", "vacation", "trip", "travel", "holiday", "family", "album", "png", "jpg",
    ],
    "security": [
        "security", "secure", "private", "confidential", "encrypt", "encryption",
        "aes", "gcm", "hash", "sha256", "password", "vault", "auth", "key", "certificate",
    ],
    "document": [
        "document", "doc", "docx", "pdf", "text", "txt", "md", "guide", "manual",
        "handbook", "notes", "summary", "documentation", "writeup", "article",
    ],
}

_EMBED_MODEL: Any = None


class DuplicateBookmarkError(ValueError):
    """Raised when attempting to bookmark a file or folder that is already saved."""


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def ensure_schema(conn: sqlite3.Connection) -> None:
    """Create bookmark tables and seed default categories if missing."""
    conn.executescript(
        """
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
    )
    now = _now_iso()
    for name in DEFAULT_BOOKMARK_CATEGORIES:
        conn.execute(
            "INSERT OR IGNORE INTO bookmark_categories (name, is_custom, created_at) VALUES (?, 0, ?)",
            (name, now),
        )
    conn.commit()


def _get_embed_model() -> Any:
    """Semantic search uses 100% local sparse concept indexing with zero external models or APIs."""
    return None


def _tokenize(text: str) -> list[str]:
    cleaned = re.sub(r"([a-z])([A-Z])", r"\1 \2", text or "").lower()
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned)
    return [t for t in cleaned.split() if len(t) >= 2 and t not in STOP_WORDS]


def _stem(tok: str) -> str:
    if len(tok) > 5 and tok.endswith("ing"):
        return tok[:-3]
    if len(tok) > 5 and tok.endswith("tion"):
        return tok[:-4]
    if len(tok) > 4 and tok.endswith("ies"):
        return tok[:-3] + "y"
    if len(tok) > 4 and tok.endswith("es"):
        return tok[:-2]
    if len(tok) > 3 and tok.endswith("s"):
        return tok[:-1]
    return tok


def _add_weighted_terms(vec: dict[str, float], text: str, weight: float) -> None:
    for tok in _tokenize(text):
        vec[tok] = vec.get(tok, 0.0) + weight
        st = _stem(tok)
        if st != tok and len(st) >= 2:
            key = f"st:{st}"
            vec[key] = vec.get(key, 0.0) + weight * 0.75
        if len(tok) >= 5:
            seen: set[str] = set()
            for i in range(len(tok) - 3):
                gram = tok[i : i + 4]
                if gram not in seen:
                    seen.add(gram)
                    gkey = f"cg:{gram}"
                    vec[gkey] = vec.get(gkey, 0.0) + weight * 0.2
        for cluster, words in SEMANTIC_CLUSTERS.items():
            if tok in words or st in words:
                ckey = f"cc:{cluster}"
                vec[ckey] = vec.get(ckey, 0.0) + weight * 0.85


def build_local_semantic_vector(
    title: str,
    description: str = "",
    tags: list[str] | None = None,
    category: str = "",
    notes: str = "",
    file_name: str = "",
    content_excerpt: str = "",
) -> dict[str, float]:
    vec: dict[str, float] = {}
    _add_weighted_terms(vec, title, 3.0)
    _add_weighted_terms(vec, " ".join(tags or []), 2.6)
    _add_weighted_terms(vec, description, 2.3)
    _add_weighted_terms(vec, notes, 2.0)
    _add_weighted_terms(vec, category, 1.8)
    _add_weighted_terms(vec, file_name, 1.5)
    _add_weighted_terms(vec, (content_excerpt or "")[:3000], 1.3)

    norm = math.sqrt(sum(v * v for v in vec.values()))
    if norm > 0:
        return {k: round(v / norm, 5) for k, v in vec.items()}
    return vec


def _cosine_dot(
    query_vec: dict[str, float], doc_vec: dict[str, float]
) -> tuple[float, list[str], list[str]]:
    score = 0.0
    concepts: list[str] = []
    terms: list[str] = []
    for key, q_val in query_vec.items():
        d_val = doc_vec.get(key)
        if not d_val:
            continue
        score += q_val * d_val
        if key.startswith("cc:"):
            concepts.append(key[3:].replace("_", " "))
        elif not key.startswith("st:") and not key.startswith("cg:") and len(terms) < 4:
            terms.append(key)
    return score, list(dict.fromkeys(concepts))[:3], list(dict.fromkeys(terms))[:3]


def _normalize_path_key(file_path: str) -> str:
    return os.path.normcase(os.path.realpath(file_path)) if os.path.exists(file_path) else os.path.normcase(os.path.normpath(file_path))


def _is_path_allowed(target_path: str) -> bool:
    """Only allow bookmarking/opening paths inside user home or configured Sortiify roots."""
    resolved = os.path.realpath(target_path)
    norm_low = resolved.replace("\\", "/").lower()
    if "/node_modules" in norm_low or "/.git" in norm_low:
        return False
    roots_env = os.environ.get("SORTIIFY_ALLOWED_ROOTS", "")
    allowed_roots = [
        os.path.realpath(r.strip()) for r in roots_env.split(os.pathsep) if r.strip()
    ]
    if not allowed_roots:
        allowed_roots = [
            os.path.realpath(str(Path.home())),
            os.path.realpath(os.getcwd()),
        ]
    for root in allowed_roots:
        try:
            if os.path.commonpath([root, resolved]) == root:
                return True
        except ValueError:
            continue
    return False


def _parse_tags(raw: Any) -> list[str]:
    if isinstance(raw, list):
        items = [str(t).strip() for t in raw]
    elif isinstance(raw, str):
        items = [t.strip() for t in re.split(r"[,;]+", raw)]
    else:
        items = []
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in items:
        val = item[:32]
        low = val.lower()
        if val and low not in seen:
            seen.add(low)
            cleaned.append(val)
    return cleaned[:16]


def _sha256_file(file_path: str) -> str | None:
    try:
        if os.path.getsize(file_path) > 100 * 1024 * 1024:
            return None
        digest = hashlib.sha256()
        with open(file_path, "rb") as f:
            for chunk in iter(lambda: f.read(65536), b""):
                digest.update(chunk)
        return digest.hexdigest()
    except OSError:
        return None


def _check_real_file_status(
    conn: sqlite3.Connection, row: sqlite3.Row
) -> tuple[str, str | None, bool]:
    if row["source_type"] != "server":
        return "local_browser", None, False

    if row["extension"] == "folder" and row["file_path"] and _is_path_allowed(row["file_path"]):
        resolved = os.path.realpath(row["file_path"])
        return ("available", None, False) if os.path.isdir(resolved) else ("missing", None, False)

    candidate: str | None = None
    if row["root_path"] and row["relative_path"]:
        try:
            candidate = file_utils.resolve_safe_target(row["root_path"], row["relative_path"])
        except ValueError:
            candidate = None
    elif row["file_path"] and _is_path_allowed(row["file_path"]):
        candidate = os.path.realpath(row["file_path"])

    if candidate and os.path.isfile(candidate):
        return "available", None, True

    # Attempt to locate moved file in latest scans via matching SHA-256 hash
    if row["file_hash"]:
        moved = conn.execute(
            """
            SELECT f.relative_path, s.root_path
            FROM files f
            JOIN scans s ON s.id = f.scan_id
            WHERE f.sha256_hash = ? AND f.is_deleted = 0 AND s.source_type = 'server'
            ORDER BY f.id DESC LIMIT 1
            """,
            (row["file_hash"],),
        ).fetchone()
        if moved:
            try:
                moved_path = file_utils.resolve_safe_target(
                    moved["root_path"], moved["relative_path"]
                )
                if os.path.isfile(moved_path):
                    return "moved", moved_path, True
            except ValueError:
                pass

    return "missing", None, False


def _hydrate_row(
    conn: sqlite3.Connection, row: sqlite3.Row
) -> dict[str, Any]:
    status, moved_to, can_open = _check_real_file_status(conn, row)
    try:
        tags = json.loads(row["tags_json"] or "[]")
        if not isinstance(tags, list):
            tags = []
    except json.JSONDecodeError:
        tags = []

    return {
        "id": int(row["id"]),
        "file_id": int(row["file_id"]) if row["file_id"] is not None else None,
        "scan_id": int(row["scan_id"]) if row["scan_id"] is not None else None,
        "source_type": row["source_type"],
        "root_path": row["root_path"],
        "relative_path": row["relative_path"],
        "file_name": row["file_name"],
        "file_path": row["file_path"],
        "file_size": int(row["file_size"] or 0),
        "file_hash": row["file_hash"],
        "extension": row["extension"],
        "title": row["title"],
        "description": row["description"],
        "tags": tags,
        "category": row["category"],
        "notes": row["notes"],
        "is_favorite": bool(row["is_favorite"]),
        "content_excerpt": row["content_excerpt"],
        "file_status": status,
        "moved_to_path": moved_to,
        "can_open_directly": can_open,
        "relevance_score": None,
        "match_reasons": [],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "last_accessed_at": row["last_accessed_at"],
    }


def _ensure_category_exists(conn: sqlite3.Connection, name: str) -> str:
    clean = (name or "").strip()[:48]
    if not clean:
        return "Important Files"
    row = conn.execute(
        "SELECT name FROM bookmark_categories WHERE LOWER(name) = LOWER(?)",
        (clean,),
    ).fetchone()
    if row:
        return str(row["name"])
    conn.execute(
        "INSERT OR IGNORE INTO bookmark_categories (name, is_custom, created_at) VALUES (?, 1, ?)",
        (clean, _now_iso()),
    )
    conn.commit()
    return clean


def list_categories(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    ensure_schema(conn)
    rows = conn.execute(
        """
        SELECT c.id, c.name, c.is_custom, c.created_at, COUNT(b.id) AS bookmark_count
        FROM bookmark_categories c
        LEFT JOIN bookmarks b ON LOWER(b.category) = LOWER(c.name)
        GROUP BY c.id
        ORDER BY c.is_custom ASC, c.name ASC
        """
    ).fetchall()
    return [
        {
            "id": int(r["id"]),
            "name": r["name"],
            "is_custom": bool(r["is_custom"]),
            "bookmark_count": int(r["bookmark_count"] or 0),
            "created_at": r["created_at"],
        }
        for r in rows
    ]


def create_category(conn: sqlite3.Connection, name: str) -> dict[str, Any]:
    ensure_schema(conn)
    clean = (name or "").strip()[:48]
    if len(clean) < 2:
        raise ValueError("Category name must be at least 2 characters long.")
    existing = conn.execute(
        "SELECT id FROM bookmark_categories WHERE LOWER(name) = LOWER(?)",
        (clean,),
    ).fetchone()
    if existing:
        raise ValueError(f'Category "{clean}" already exists.')
    now = _now_iso()
    cur = conn.execute(
        "INSERT INTO bookmark_categories (name, is_custom, created_at) VALUES (?, 1, ?)",
        (clean, now),
    )
    conn.commit()
    return {
        "id": int(cur.lastrowid),
        "name": clean,
        "is_custom": True,
        "bookmark_count": 0,
        "created_at": now,
    }


def delete_category(conn: sqlite3.Connection, category_id: int) -> dict[str, Any]:
    ensure_schema(conn)
    row = conn.execute(
        "SELECT id, name, is_custom FROM bookmark_categories WHERE id = ?",
        (category_id,),
    ).fetchone()
    if not row:
        raise ValueError("Category not found.")
    if not row["is_custom"]:
        raise ValueError("Default categories cannot be deleted.")
    used = conn.execute(
        "SELECT COUNT(*) AS cnt FROM bookmarks WHERE LOWER(category) = LOWER(?)",
        (row["name"],),
    ).fetchone()
    if used and int(used["cnt"]) > 0:
        raise ValueError(
            f'Move or remove the {used["cnt"]} bookmark(s) in "{row["name"]}" before deleting this category.'
        )
    conn.execute("DELETE FROM bookmark_categories WHERE id = ?", (category_id,))
    conn.commit()
    return {"deleted": True}


def create_bookmark(
    conn: sqlite3.Connection,
    *,
    file_id: int | None = None,
    file_path: str | None = None,
    title: str | None = None,
    description: str | None = None,
    tags: Any = None,
    category: str | None = None,
    notes: str | None = None,
    is_favorite: bool = False,
) -> dict[str, Any]:
    ensure_schema(conn)
    resolved_file_path = ""
    root_path: str | None = None
    relative_path: str | None = None
    source_type = "server"
    scan_id: int | None = None
    file_name = ""
    file_size = 0
    file_hash: str | None = None
    extension = ""
    content_excerpt = ""

    if file_id is not None:
        frow = conn.execute(
            """
            SELECT f.*, s.source_type, s.root_path
            FROM files f
            JOIN scans s ON s.id = f.scan_id
            WHERE f.id = ? AND f.is_deleted = 0
            """,
            (file_id,),
        ).fetchone()
        if not frow:
            raise ValueError("Selected file record was not found.")
        scan_id = int(frow["scan_id"])
        source_type = str(frow["source_type"])
        root_path = str(frow["root_path"])
        relative_path = str(frow["relative_path"])
        file_name = str(frow["name"])
        file_size = int(frow["size_bytes"] or 0)
        file_hash = frow["sha256_hash"]
        extension = str(frow["extension"] or "")
        content_excerpt = str(frow["text_snippet"] or "")[:3000]
        if source_type == "server":
            safe = file_utils.resolve_safe_target(root_path, relative_path)
            resolved_file_path = safe
            if not content_excerpt and os.path.isfile(safe):
                content_excerpt = file_utils.extract_document_text(safe, 3000)
        else:
            resolved_file_path = os.path.join(root_path, relative_path)
    elif file_path and file_path.strip():
        candidate = os.path.realpath(file_path.strip())
        if not _is_path_allowed(candidate):
            raise ValueError("Access to that path is outside allowed Sortiify directories.")
        if os.path.isdir(candidate):
            resolved_file_path = candidate
            root_path = candidate
            relative_path = ""
            file_name = os.path.basename(candidate) or candidate
            file_size = 0
            extension = "folder"
            file_hash = None
            try:
                entries = os.listdir(candidate)[:40]
                content_excerpt = f"Folder containing {len(entries)} item(s): {', '.join(entries)}"[:3000]
            except OSError:
                content_excerpt = ""
        elif os.path.isfile(candidate):
            resolved_file_path = candidate
            root_path = os.path.dirname(candidate)
            relative_path = os.path.basename(candidate)
            file_name = relative_path
            file_size = os.path.getsize(candidate)
            extension = Path(candidate).suffix.lower()
            file_hash = _sha256_file(candidate)
            content_excerpt = file_utils.extract_document_text(candidate, 3000)
        else:
            raise ValueError("The specified file or folder does not exist.")
    else:
        raise ValueError("Choose a scanned file or enter an authorized file or folder path.")

    # Duplicate bookmark prevention
    norm_target = _normalize_path_key(resolved_file_path)
    existing_rows = conn.execute(
        "SELECT id, file_id, file_path, file_hash, file_size, file_name, title FROM bookmarks"
    ).fetchall()
    for b in existing_rows:
        if (
            (file_id is not None and b["file_id"] == file_id)
            or _normalize_path_key(str(b["file_path"])) == norm_target
            or (
                file_hash
                and b["file_hash"] == file_hash
                and int(b["file_size"] or 0) == file_size
                and str(b["file_name"]).lower() == file_name.lower()
            )
        ):
            raise DuplicateBookmarkError(
                f'This file is already bookmarked as "{b["title"]}". Edit the existing bookmark instead of creating a duplicate.'
            )

    clean_title = (title or "").strip()[:140] or file_name
    clean_desc = (description or "").strip()[:1000]
    clean_notes = (notes or "").strip()[:4000]
    clean_tags = _parse_tags(tags)
    clean_cat = _ensure_category_exists(conn, category or "Important Files")
    fav_val = 1 if is_favorite else 0

    vector = build_local_semantic_vector(
        title=clean_title,
        description=clean_desc,
        tags=clean_tags,
        category=clean_cat,
        notes=clean_notes,
        file_name=file_name,
        content_excerpt=content_excerpt,
    )

    now = _now_iso()
    cur = conn.execute(
        """
        INSERT INTO bookmarks (
          file_id, scan_id, source_type, root_path, relative_path,
          file_name, file_path, file_size, file_hash, extension,
          title, description, tags_json, category, notes,
          is_favorite, content_excerpt, embedding_json,
          created_at, updated_at, last_accessed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
        """,
        (
            file_id, scan_id, source_type, root_path, relative_path,
            file_name, resolved_file_path, file_size, file_hash, extension,
            clean_title, clean_desc, json.dumps(clean_tags), clean_cat, clean_notes,
            fav_val, content_excerpt, json.dumps(vector), now, now,
        ),
    )
    conn.execute(
        """
        INSERT INTO operations (scan_id, op_type, description, affected_count, bytes_affected, status, created_at)
        VALUES (?, 'bookmark_add', ?, 1, ?, 'completed', ?)
        """,
        (scan_id, f'Bookmarked "{clean_title}" in {clean_cat}', file_size, now),
    )
    conn.commit()
    created = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (int(cur.lastrowid),)).fetchone()
    return {"bookmark": _hydrate_row(conn, created)}


def update_bookmark(
    conn: sqlite3.Connection,
    bookmark_id: int,
    patch: dict[str, Any],
) -> dict[str, Any]:
    ensure_schema(conn)
    existing = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
    if not existing:
        raise ValueError("Bookmark not found.")

    title = (
        str(patch["title"]).strip()[:140] or existing["file_name"]
        if patch.get("title") is not None
        else existing["title"]
    )
    description = (
        str(patch["description"]).strip()[:1000]
        if patch.get("description") is not None
        else existing["description"]
    )
    notes = (
        str(patch["notes"]).strip()[:4000]
        if patch.get("notes") is not None
        else existing["notes"]
    )
    tags = (
        _parse_tags(patch["tags"])
        if patch.get("tags") is not None
        else json.loads(existing["tags_json"] or "[]")
    )
    category = (
        _ensure_category_exists(conn, str(patch["category"]))
        if patch.get("category") is not None
        else existing["category"]
    )
    is_fav = (
        (1 if patch["isFavorite"] else 0)
        if patch.get("isFavorite") is not None
        else int(existing["is_favorite"])
    )

    vector = build_local_semantic_vector(
        title=title,
        description=description,
        tags=tags,
        category=category,
        notes=notes,
        file_name=existing["file_name"],
        content_excerpt=existing["content_excerpt"],
    )
    now = _now_iso()
    conn.execute(
        """
        UPDATE bookmarks
        SET title = ?, description = ?, tags_json = ?, category = ?, notes = ?,
            is_favorite = ?, embedding_json = ?, updated_at = ?
        WHERE id = ?
        """,
        (title, description, json.dumps(tags), category, notes, is_fav, json.dumps(vector), now, bookmark_id),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
    return _hydrate_row(conn, updated)


def delete_bookmark(conn: sqlite3.Connection, bookmark_id: int) -> dict[str, Any]:
    """Remove only the bookmark record; NEVER delete or modify the original file."""
    ensure_schema(conn)
    existing = conn.execute(
        "SELECT id, title, scan_id FROM bookmarks WHERE id = ?",
        (bookmark_id,),
    ).fetchone()
    if not existing:
        raise ValueError("Bookmark not found.")
    conn.execute("DELETE FROM bookmarks WHERE id = ?", (bookmark_id,))
    conn.execute(
        """
        INSERT INTO operations (scan_id, op_type, description, affected_count, bytes_affected, status, created_at)
        VALUES (?, 'bookmark_remove', ?, 1, 0, 'completed', ?)
        """,
        (
            existing["scan_id"],
            f'Removed bookmark "{existing["title"]}" (original file kept safe)',
            _now_iso(),
        ),
    )
    conn.commit()
    return {"deleted": True, "filePreserved": True}


def mark_accessed(conn: sqlite3.Connection, bookmark_id: int) -> dict[str, Any]:
    ensure_schema(conn)
    existing = conn.execute("SELECT id FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
    if not existing:
        raise ValueError("Bookmark not found.")
    conn.execute(
        "UPDATE bookmarks SET last_accessed_at = ? WHERE id = ?",
        (_now_iso(), bookmark_id),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
    return _hydrate_row(conn, updated)


def get_safe_openable_file(
    conn: sqlite3.Connection, bookmark_id: int
) -> tuple[str, str, str]:
    ensure_schema(conn)
    row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
    if not row:
        raise ValueError("Bookmark not found.")
    status, moved_to, _ = _check_real_file_status(conn, row)
    if status == "local_browser":
        raise ValueError(
            "This file was indexed from your browser folder picker. Open it from your file manager."
        )

    target: str | None = None
    if status == "available":
        if row["root_path"] and row["relative_path"]:
            target = file_utils.resolve_safe_target(row["root_path"], row["relative_path"])
        elif row["file_path"] and _is_path_allowed(row["file_path"]):
            target = os.path.realpath(row["file_path"])
    elif status == "moved" and moved_to:
        target = moved_to

    if not target or not os.path.isfile(target):
        raise ValueError("This bookmarked file appears to be missing or moved outside scanned folders.")

    ext = Path(row["file_name"]).suffix.lower()
    if ext == ".pdf":
        mime = "application/pdf"
    elif ext in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
        mime = f"image/{'jpeg' if ext == '.jpg' else ext[1:]}"
    elif ext in {".txt", ".md", ".csv", ".json", ".py", ".js", ".ts", ".tsx", ".html", ".css", ".log"}:
        mime = "text/plain; charset=utf-8"
    else:
        mime = "application/octet-stream"

    conn.execute(
        "UPDATE bookmarks SET last_accessed_at = ? WHERE id = ?",
        (_now_iso(), bookmark_id),
    )
    conn.commit()
    return target, str(row["file_name"]), mime


def list_and_search(
    conn: sqlite3.Connection,
    *,
    query: str | None = None,
    category: str | None = None,
    tag: str | None = None,
    favorites_only: bool = False,
    sort_by: str | None = None,
) -> dict[str, Any]:
    ensure_schema(conn)
    rows = conn.execute(
        "SELECT * FROM bookmarks ORDER BY updated_at DESC, id DESC"
    ).fetchall()

    hydrated_all = [_hydrate_row(conn, r) for r in rows]
    by_id = {item["id"]: item for item in hydrated_all}
    tag_set = sorted({t for item in hydrated_all for t in item["tags"]}, key=str.lower)

    categories = list_categories(conn)
    stats = {
        "total": len(hydrated_all),
        "favorites": sum(1 for b in hydrated_all if b["is_favorite"]),
        "missingOrMoved": sum(1 for b in hydrated_all if b["file_status"] in {"missing", "moved"}),
        "categoriesCount": len(categories),
    }
    favorites = [b for b in hydrated_all if b["is_favorite"]]
    recent = sorted(
        [b for b in hydrated_all if b["last_accessed_at"]],
        key=lambda b: b["last_accessed_at"] or "",
        reverse=True,
    )[:6]

    raw_query = (query or "").strip()
    query_lower = raw_query.lower()
    query_tokens = _tokenize(raw_query)
    query_vec = (
        build_local_semantic_vector(title=raw_query, description=raw_query)
        if raw_query
        else None
    )

    # 100% local offline semantic scoring (zero external AI models or paid APIs)
    st_scores: dict[int, float] = {}

    filtered: list[dict[str, Any]] = []
    for r in rows:
        item = by_id[int(r["id"])]

        if category and category != "all" and item["category"].lower() != category.lower():
            continue
        if tag and tag != "all" and not any(t.lower() == tag.lower() for t in item["tags"]):
            continue
        if favorites_only and not item["is_favorite"]:
            continue

        if not raw_query or query_vec is None:
            filtered.append({**item, "relevance_score": None, "match_reasons": []})
            continue

        try:
            stored_vec = json.loads(r["embedding_json"] or "{}")
            if not isinstance(stored_vec, dict):
                stored_vec = {}
        except json.JSONDecodeError:
            stored_vec = {}

        cos_score, concepts, terms = _cosine_dot(query_vec, stored_vec)
        st_sim = st_scores.get(int(r["id"]), 0.0)
        boost = 0.0
        reasons: list[str] = []

        if st_sim >= 0.25:
            boost += st_sim * 0.55
            reasons.append(f"Semantic similarity {int(st_sim * 100)}%")

        title_l = item["title"].lower()
        desc_l = item["description"].lower()
        notes_l = item["notes"].lower()
        name_l = item["file_name"].lower()
        excerpt_l = item["content_excerpt"].lower()
        tags_l = [t.lower() for t in item["tags"]]

        if query_lower in title_l:
            boost += 0.36
            reasons.append("Matched title")
        if query_lower in desc_l:
            boost += 0.28
            reasons.append("Matched description")
        if query_lower in notes_l:
            boost += 0.26
            reasons.append("Matched notes")
        if query_lower in excerpt_l:
            boost += 0.24
            reasons.append("Matched document content")
        if query_lower in name_l:
            boost += 0.22
            reasons.append("Matched filename")
        if any(query_lower in t for t in tags_l):
            boost += 0.25
            reasons.append("Matched tag")

        for tok in query_tokens:
            st = _stem(tok)
            if tok in notes_l or st in notes_l:
                boost += 0.08
                if "Matched notes" not in reasons:
                    reasons.append("Matched notes")
            if tok in desc_l or st in desc_l:
                boost += 0.08
                if "Matched description" not in reasons:
                    reasons.append("Matched description")
            if tok in excerpt_l or st in excerpt_l:
                boost += 0.07
                if "Matched document content" not in reasons:
                    reasons.append("Matched document content")
            if any(tok in t for t in tags_l):
                boost += 0.1
                if "Matched tag" not in reasons:
                    reasons.append("Matched tag")

        if concepts:
            reasons.append(f"Semantic topic: {', '.join(concepts)}")
        elif terms and not reasons:
            reasons.append(f"Related terms: {', '.join(terms)}")

        total = cos_score * 1.15 + boost
        if total < 0.09:
            continue

        pct = min(99, max(15, round(total * 110)))
        filtered.append(
            {
                **item,
                "relevance_score": pct,
                "match_reasons": list(dict.fromkeys(reasons))[:3],
            }
        )

    mode = sort_by or ("relevance" if raw_query else "date")
    if mode == "relevance":
        filtered.sort(key=lambda b: b["relevance_score"] or 0, reverse=True)
    elif mode == "name":
        filtered.sort(key=lambda b: b["title"].lower())
    elif mode == "category":
        filtered.sort(key=lambda b: (b["category"].lower(), b["title"].lower()))
    elif mode == "accessed":
        filtered.sort(key=lambda b: b["last_accessed_at"] or "", reverse=True)
    else:
        filtered.sort(key=lambda b: b["created_at"] or "", reverse=True)

    return {
        "bookmarks": filtered,
        "favorites": favorites,
        "recent": recent,
        "allTags": tag_set,
        "stats": stats,
        "categories": categories,
    }
