"""
Path confinement, validation, and formatting helpers for Sortiify's Python backend.
"""

from __future__ import annotations

import math
import os
import re

import config


def is_system_critical_path(target_path: str) -> bool:
    """Return True if target_path points inside a protected OS or internal app directory."""
    resolved = os.path.abspath(target_path)
    normalized = resolved.replace("\\", "/").lower()

    if normalized == "/" or re.match(r"^[a-z]:/?$", normalized):
        return True

    for forbidden in config.FORBIDDEN_SYSTEM_PATHS:
        f_norm = forbidden.replace("\\", "/").lower()
        if f_norm == "/":
            continue
        if normalized == f_norm or normalized.startswith(f"{f_norm}/"):
            return True

    if "/node_modules" in normalized or "/.git" in normalized:
        return True

    return False


def sanitize_relative_path(rel_path: str) -> str:
    """Strip null bytes and traversal segments from a relative path."""
    cleaned = (rel_path or "").replace("\x00", "").replace("\\", "/")
    segments = [seg for seg in cleaned.split("/") if seg and seg not in {".", ".."}]
    return "/".join(segments)


def resolve_safe_target(base_dir: str, rel_path: str) -> str:
    """Resolve rel_path strictly inside base_dir, rejecting path traversal."""
    base_resolved = os.path.realpath(base_dir)
    safe_rel = sanitize_relative_path(rel_path)
    candidate = os.path.realpath(os.path.join(base_resolved, safe_rel))
    try:
        common = os.path.commonpath([base_resolved, candidate])
    except ValueError as err:
        raise ValueError(f"Path traversal blocked: {rel_path}") from err
    if common != base_resolved:
        raise ValueError(f"Path traversal blocked: {rel_path}")
    return candidate


def validate_user_selected_directory(dir_path: str) -> str:
    """Validate and resolve a user-selected directory path safely."""
    if not dir_path or not isinstance(dir_path, str):
        raise ValueError("Directory path is required.")
    clean = dir_path.replace("\x00", "").strip()
    if not clean:
        raise ValueError("Directory path cannot be empty.")
    resolved = os.path.realpath(clean)
    if is_system_critical_path(resolved):
        raise ValueError(f'Access denied: "{resolved}" is a protected system directory.')
    return resolved


def is_path_allowed(target_path: str) -> bool:
    """Verify target_path stays within configured safe base roots and isn't protected."""
    if not target_path or not isinstance(target_path, str):
        return False
    clean = target_path.replace("\x00", "").strip()
    if not clean:
        return False
    try:
        resolved = os.path.realpath(clean)
    except OSError:
        return False
    if is_system_critical_path(resolved):
        return False
    for root in config.get_safe_server_base_roots():
        root_resolved = os.path.realpath(root)
        try:
            if os.path.commonpath([root_resolved, resolved]) == root_resolved:
                return True
        except ValueError:
            continue
    return False


def is_temp_file(file_name: str, extension: str) -> bool:
    """Identify temporary, lock, cache, or OS metadata clutter files."""
    lower_name = (file_name or "").lower()
    lower_ext = (extension or "").lower()
    if lower_name in config.TEMP_FILE_NAMES:
        return True
    if lower_ext in config.TEMP_EXTENSIONS:
        return True
    if lower_name.startswith("~$") or lower_name.endswith("~"):
        return True
    return False


def format_bytes(size_bytes: int | float) -> str:
    """Format byte counts into readable B/KB/MB/GB/TB strings."""
    if not isinstance(size_bytes, (int, float)) or not math.isfinite(size_bytes) or size_bytes <= 0:
        return "0 B"
    units = ("B", "KB", "MB", "GB", "TB")
    idx = min(int(math.log(size_bytes, 1024)), len(units) - 1)
    value = size_bytes / (1024 ** idx)
    if value >= 100 or idx == 0:
        return f"{value:.0f} {units[idx]}"
    return f"{value:.1f} {units[idx]}"


def safe_header_filename(name: str) -> str:
    """Strip CR/LF/quote characters from Content-Disposition filenames."""
    return re.sub(r'[\r\n"]', "_", os.path.basename(name) or "download")
