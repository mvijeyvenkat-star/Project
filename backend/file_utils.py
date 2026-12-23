"""
Shared safe file path confinement and document text extraction utilities
for Sortiify's local Python backend.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    import fitz  # PyMuPDF
except ImportError:
    fitz = None

try:
    import docx  # python-docx
except ImportError:
    docx = None


def resolve_safe_target(root_path: str, relative_path: str) -> str:
    """Confine resolved file paths strictly inside root_path."""
    base = os.path.realpath(root_path)
    candidate = os.path.realpath(os.path.join(base, relative_path))
    if os.path.commonpath([base, candidate]) != base or candidate == base:
        raise ValueError("Path traversal outside scanned directory is not allowed.")
    return candidate


def extract_document_text(file_path: str, max_chars: int = 8000) -> str:
    """Extract readable text locally from PDF, DOCX, or plain text files."""
    ext = Path(file_path).suffix.lower()
    try:
        if ext == ".pdf" and fitz is not None:
            chunks: list[str] = []
            with fitz.open(file_path) as doc:
                for page in doc:
                    chunks.append(page.get_text("text"))
                    if sum(len(c) for c in chunks) >= max_chars:
                        break
            return " ".join(chunks)[:max_chars]
        if ext == ".docx" and docx is not None:
            document = docx.Document(file_path)
            return " ".join(p.text for p in document.paragraphs)[:max_chars]
        if ext in {".txt", ".md", ".csv", ".py", ".js", ".ts", ".json", ".log"}:
            with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                return f.read(max_chars)
    except OSError:
        return ""
    return ""
