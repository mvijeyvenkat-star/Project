# Sortiify Python / Flask Backend

This directory contains the complete standalone **Python + Flask** backend for **Sortiify** covering all 41 `/api/*` endpoints across the 10 features:

- Overview & Storage Analytics (plus CSV export)
- Smart Organizer (`type`, `date`, `size`, custom rules)
- Duplicate Finder (`exact_sha256`, `perceptual_image`, `text_similarity`, `metadata_size`)
- Smart Classification (offline rule-based — zero AI APIs)
- Smart Cleanup (temporary, large, unused, duplicate files & empty folders)
- Bulk Renamer (prefix, suffix, find/replace, regex, pattern tokens, numbering, case transforms)
- File Explorer (folder browsing & safe inline preview/download)
- Semantic Bookmarks (files & folders, local offline vector search — zero AI APIs)
- Activity History, Quarantine Recovery & Undo Rollback

## Run Standalone (Flask serves API + built UI)

```bash
pip install -r backend/requirements.txt
cd frontend && npm run build
python backend/app.py
```

By default Flask binds to `http://127.0.0.1:5000` (override with `HOST` and `PORT`).

## Use Flask During Vite Development

Start Flask in one terminal:

```bash
python backend/app.py
```

Then start the web app with proxying enabled:

```bash
cd frontend && npm run dev
```

Or specify a custom local Flask URL with `FLASK_API_URL=http://127.0.0.1:5000`.

## Environment Variables

- `SORTIIFY_DATA_DIR` — directory containing `sortiify.db` (defaults to `./data`)
- `SORTIIFY_ALLOWED_ROOTS` — optional path-separated list of authorized directories for browsing and file access
- `HOST` / `PORT` — Flask bind address and port (defaults to `127.0.0.1:5000`)

## Modules

| File | Purpose |
| --- | --- |
| `app.py` | Flask entry point registering all 41 `/api/*` routes and `dist/` SPA fallback |
| `config.py` | Shared constants, default settings, forbidden system paths, categories |
| `db.py` | SQLite schema bootstrap (WAL mode, foreign keys) & settings CRUD |
| `security.py` | Path-traversal confinement, system-path blocking, formatting helpers |
| `smart_classifier.py` | Offline rule-based classification & manual extension overrides |
| `scanner.py` | Server & browser folder scanning, SHA-256, optional Pillow dHash |
| `duplicates.py` | 4-engine duplicate detection |
| `organizer.py` | Organization planning, collision-safe moves & OS scripts |
| `renamer.py` | Bulk rename preview, conflict checks & OS scripts |
| `cleanup.py` | Cleanup analyzer, quarantine & confirmed permanent delete |
| `recovery.py` | Quarantine restore, purge & operation undo rollback |
| `analytics.py` | Dashboard analytics, recommendations & CSV report export |
| `bookmarks.py` | Semantic Bookmark Manager (files + folders, local vector search) |
| `file_utils.py` | Shared safe path resolver & optional PDF/DOCX text extraction |
