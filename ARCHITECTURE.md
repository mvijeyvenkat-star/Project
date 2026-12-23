# Sortiify — Architecture

## 1. Application layout

Sortiify is organized as a separate frontend and backend:

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, and Chart.js.
- **Backend:** Python 3 and Flask REST API.
- **Database:** SQLite, stored locally in the project-level `data/` directory.

## 2. Frontend

The `frontend/` directory contains the user interface.

- `src/App.tsx` — application entry and theme state.
- `src/components/` — landing page, dashboard shell, and feature views.
- `src/components/views/` — organizer, duplicate finder, cleanup, renamer, analytics, recovery, explorer, classification, and bookmarks.
- `src/utils/` — browser scanning, formatting, and PDF report utilities.
- `public/` — static assets and the guide character files.

## 3. Backend

The `backend/` directory contains the Flask API and its service modules.

- `app.py` — Flask application and REST API routes.
- `scanner.py` — directory scanning and file metadata extraction.
- `duplicates.py` — duplicate detection.
- `smart_classifier.py` — local file classification.
- `organizer.py` — safe file organization operations.
- `renamer.py` — bulk renaming.
- `cleanup.py` and `recovery.py` — cleanup, quarantine, and recovery.
- `bookmarks.py` — semantic bookmark management.
- `analytics.py` — storage analytics and report data.
- `db.py` — SQLite schema and database access.
- `security.py` and `file_utils.py` — safe path and file handling.

## 4. Request flow

During development, the Vite server proxies `/api/*` requests to Flask at
`http://127.0.0.1:5000`. In production, Flask serves the compiled frontend from
`frontend/dist` and handles API requests from the same local origin.

## 5. File safety

- Scanning is limited to folders selected by the user.
- Backend path checks prevent traversal outside permitted roots.
- System-critical directories are blocked.
- Cleanup uses quarantine and recovery where supported; permanent deletion
  requires explicit user confirmation.
- File contents are processed locally; the application does not require a paid
  AI API.
