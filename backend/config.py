"""
Central configuration constants for Sortiify's Python / Flask backend.
Mirrors the TypeScript server configuration so both adapters share the exact
same SQLite schema, defaults, and safety boundaries.
"""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("SORTIIFY_DATA_DIR", str(BASE_DIR / "data")))
DB_PATH = str(DATA_DIR / "sortiify.db")
DIST_DIR = BASE_DIR / "frontend" / "dist"

QUARANTINE_FOLDER_NAME = ".sortiify_quarantine"
MAX_TEXT_SNIPPET_LENGTH = 2500
MAX_KEYWORDS_COUNT = 60
MAX_EXTRACT_FILE_SIZE_BYTES = 15 * 1024 * 1024  # 15 MB cap for text/image extraction
MAX_HASH_FILE_SIZE_BYTES = 100 * 1024 * 1024    # 100 MB cap for SHA-256 hashing

DEFAULT_SETTINGS: dict[str, object] = {
    "large_file_mb": 50,
    "unused_days": 180,
    "image_similarity_threshold": 85,
    "text_similarity_threshold": 75,
    "default_organize_scheme": "type",
    "quarantine_enabled": True,
    "exclude_hidden_files": True,
}

FORBIDDEN_SYSTEM_PATHS: tuple[str, ...] = (
    "/",
    "/bin",
    "/boot",
    "/dev",
    "/etc",
    "/lib",
    "/lib64",
    "/proc",
    "/root",
    "/run",
    "/sbin",
    "/sys",
    "/usr",
    "/var",
    "/System",
    "/Library",
    "/Applications",
    "C:\\Windows",
    "C:\\Program Files",
    "C:\\Program Files (x86)",
)

TEMP_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".tmp",
        ".temp",
        ".bak",
        ".swp",
        ".swo",
        ".crdownload",
        ".part",
        ".dmp",
        ".cache",
    }
)

TEMP_FILE_NAMES: frozenset[str] = frozenset(
    {
        ".ds_store",
        "thumbs.db",
        "desktop.ini",
        ".localized",
    }
)

SUPPORTED_CATEGORIES: tuple[str, ...] = (
    "Documents",
    "Images",
    "Videos",
    "Audio",
    "Archives",
    "Code & Data",
    "Installers & Temp",
)

DEFAULT_BOOKMARK_CATEGORIES: tuple[str, ...] = (
    "Academic",
    "Projects",
    "Personal",
    "Work",
    "Documents",
    "Images",
    "Important Files",
)


def get_safe_server_base_roots() -> list[str]:
    """Return resolved root directories allowed for server-side browsing & file access."""
    env_roots = os.environ.get("SORTIIFY_ALLOWED_ROOTS", "").strip()
    if env_roots:
        return [
            os.path.realpath(p.strip())
            for p in env_roots.split(os.pathsep)
            if p.strip()
        ]
    candidates = [
        str(BASE_DIR),
        str(Path.home()),
        os.environ.get("TMPDIR") or "/tmp",
    ]
    seen: set[str] = set()
    roots: list[str] = []
    for item in candidates:
        resolved = os.path.realpath(item)
        if resolved not in seen:
            seen.add(resolved)
            roots.append(resolved)
    return roots
