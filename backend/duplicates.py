"""
Multi-method Duplicate Finder for Sortiify's Python/Flask backend.
Implements 4 detection engines:
1. exact_sha256     — Exact byte-for-byte SHA-256 hash matches
2. perceptual_image — 64-bit dHash Hamming similarity for visually similar images
3. text_similarity  — Keyword Jaccard similarity for near-duplicate documents
4. metadata_size    — Extension, near-identical file size, and normalized filename similarity
"""

from __future__ import annotations

import re
import sqlite3
from typing import Any

import db as db_mod


def _hamming_distance_hex64(a: str, b: str) -> int:
    if len(a) != 16 or len(b) != 16:
        return 64
    try:
        xor_val = int(a, 16) ^ int(b, 16)
    except ValueError:
        return 64
    return xor_val.bit_count()


def _jaccard_similarity(tokens_a: list[str], tokens_b: list[str]) -> float:
    if not tokens_a or not tokens_b:
        return 0.0
    set_a = set(tokens_a)
    set_b = set(tokens_b)
    intersection = len(set_a & set_b)
    union = len(set_a | set_b)
    return 0.0 if union == 0 else (intersection / union) * 100.0


def _normalize_name_tokens(file_name: str) -> list[str]:
    base = re.sub(r"\.[^.]+$", "", file_name or "")
    cleaned = re.sub(r"\(\d+\)|copy|final|v\d+|draft", " ", base, flags=re.IGNORECASE)
    cleaned = re.sub(r"([a-z])([A-Z])", r"\1 \2", cleaned).lower()
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned)
    return [t for t in cleaned.split() if len(t) >= 2]


def _pair_key(a: int, b: int) -> tuple[int, int]:
    return (a, b) if a < b else (b, a)


def detect_duplicates_for_scan(conn: sqlite3.Connection, scan_id: int) -> dict[str, int]:
    settings = db_mod.get_app_settings(conn)

    with conn:
        conn.execute("DELETE FROM duplicates WHERE scan_id = ?", (scan_id,))

    files = conn.execute(
        """
        SELECT id, name, path, relative_path, extension, size_bytes,
               sha256_hash, perceptual_hash, text_keywords, modified_at
        FROM files
        WHERE scan_id = ? AND is_deleted = 0
        ORDER BY modified_at ASC, LENGTH(relative_path) ASC, id ASC
        """,
        (scan_id,),
    ).fetchall()

    matched_pairs: set[tuple[int, int]] = set()
    records: list[tuple[Any, ...]] = []
    exact_count = 0
    perceptual_count = 0
    text_count = 0
    metadata_count = 0

    # 1. Exact SHA-256 duplicate groups
    by_hash: dict[str, list[sqlite3.Row]] = {}
    for f in files:
        sha = f["sha256_hash"]
        if not sha or int(f["size_bytes"] or 0) == 0:
            continue
        by_hash.setdefault(sha, []).append(f)

    for sha, group in by_hash.items():
        if len(group) < 2:
            continue
        original = group[0]
        for dup in group[1:]:
            matched_pairs.add(_pair_key(int(original["id"]), int(dup["id"])))
            records.append(
                (
                    scan_id,
                    f"sha256:{sha[:12]}",
                    "exact_sha256",
                    100.0,
                    int(original["id"]),
                    int(dup["id"]),
                    int(dup["size_bytes"] or 0),
                )
            )
            exact_count += 1

    # 2. Perceptual image similarity (dHash)
    img_threshold = float(settings.get("image_similarity_threshold", 85))
    images = [f for f in files if f["perceptual_hash"] and len(str(f["perceptual_hash"])) == 16]
    max_imgs = min(len(images), 600)
    for i in range(max_imgs):
        for j in range(i + 1, max_imgs):
            a = images[i]
            b = images[j]
            pk = _pair_key(int(a["id"]), int(b["id"]))
            if pk in matched_pairs:
                continue
            dist = _hamming_distance_hex64(str(a["perceptual_hash"]), str(b["perceptual_hash"]))
            sim = round(((64 - dist) / 64) * 100.0, 1)
            if sim >= img_threshold:
                matched_pairs.add(pk)
                if int(a["size_bytes"] or 0) >= int(b["size_bytes"] or 0):
                    orig, dup = a, b
                else:
                    orig, dup = b, a
                records.append(
                    (
                        scan_id,
                        f"img:{orig['id']}",
                        "perceptual_image",
                        sim,
                        int(orig["id"]),
                        int(dup["id"]),
                        int(dup["size_bytes"] or 0),
                    )
                )
                perceptual_count += 1

    # 3. Document text keyword similarity
    text_threshold = float(settings.get("text_similarity_threshold", 75))
    text_docs: list[tuple[sqlite3.Row, list[str]]] = []
    for f in files:
        raw_kw = f["text_keywords"]
        if not raw_kw:
            continue
        tokens = [t for t in str(raw_kw).split(",") if t]
        if len(tokens) >= 4:
            text_docs.append((f, tokens))

    max_docs = min(len(text_docs), 450)
    for i in range(max_docs):
        for j in range(i + 1, max_docs):
            a_file, a_tok = text_docs[i]
            b_file, b_tok = text_docs[j]
            pk = _pair_key(int(a_file["id"]), int(b_file["id"]))
            if pk in matched_pairs:
                continue
            sim = round(_jaccard_similarity(a_tok, b_tok), 1)
            if sim >= text_threshold:
                matched_pairs.add(pk)
                records.append(
                    (
                        scan_id,
                        f"doc:{a_file['id']}",
                        "text_similarity",
                        sim,
                        int(a_file["id"]),
                        int(b_file["id"]),
                        int(b_file["size_bytes"] or 0),
                    )
                )
                text_count += 1

    # 4. Metadata & size similarity
    by_ext: dict[str, list[sqlite3.Row]] = {}
    for f in files:
        if int(f["size_bytes"] or 0) < 1024 or not f["extension"]:
            continue
        ext_l = str(f["extension"]).lower()
        by_ext.setdefault(ext_l, []).append(f)

    for ext_l, ext_files in by_ext.items():
        if len(ext_files) < 2:
            continue
        capped = ext_files[:300]
        for i in range(len(capped)):
            for j in range(i + 1, len(capped)):
                a = capped[i]
                b = capped[j]
                pk = _pair_key(int(a["id"]), int(b["id"]))
                if pk in matched_pairs:
                    continue
                size_a = int(a["size_bytes"] or 0)
                size_b = int(b["size_bytes"] or 0)
                max_size = max(size_a, size_b)
                if max_size <= 0:
                    continue
                diff_ratio = abs(size_a - size_b) / max_size
                if diff_ratio > 0.02:
                    continue
                name_sim = _jaccard_similarity(
                    _normalize_name_tokens(str(a["name"])),
                    _normalize_name_tokens(str(b["name"])),
                )
                if name_sim >= 75.0:
                    matched_pairs.add(pk)
                    combined_sim = min(99.5, round((1.0 - diff_ratio) * 40.0 + name_sim * 0.6, 1))
                    records.append(
                        (
                            scan_id,
                            f"meta:{ext_l}:{a['id']}",
                            "metadata_size",
                            combined_sim,
                            int(a["id"]),
                            int(b["id"]),
                            size_b,
                        )
                    )
                    metadata_count += 1

    if records:
        with conn:
            conn.executemany(
                """
                INSERT INTO duplicates
                  (scan_id, group_key, method, similarity_pct, original_file_id, duplicate_file_id, wasted_bytes, resolved)
                VALUES (?, ?, ?, ?, ?, ?, ?, 0)
                """,
                records,
            )

    return {
        "totalPairs": len(records),
        "exactCount": exact_count,
        "perceptualCount": perceptual_count,
        "textCount": text_count,
        "metadataCount": metadata_count,
    }
