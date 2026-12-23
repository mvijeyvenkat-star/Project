# Sortiify — Smart File Organization & Duplicate Finder

Sortiify is a local-first file organization application. The frontend is built with
React, TypeScript, and Vite. The backend is built with Python and Flask, and stores
metadata in a local SQLite database.

## Project structure

```text
Sortiify/
├── frontend/                 # React + TypeScript user interface
│   ├── src/                  # Pages, components, views, styles, utilities
│   ├── public/               # Static assets and guide character files
│   ├── src-tauri/            # Optional Tauri desktop wrapper
│   ├── scripts/              # Desktop build scripts
│   ├── package.json
│   ├── vite.config.ts
│   └── index.html
├── backend/                  # Python + Flask REST API
│   ├── app.py                # Flask API entry point
│   ├── requirements.txt
│   ├── db.py                 # SQLite setup
│   ├── scanner.py
│   ├── organizer.py
│   ├── duplicates.py
│   ├── smart_classifier.py
│   └── ...
├── .env.example
├── .gitignore
└── README.md
```

## Requirements

- Python 3.10 or newer
- Node.js 20 or newer and npm
- Windows, macOS, or Linux

## Run Sortiify (two terminals)

### 1. Start the backend

From the project root:

```bash
python -m venv .venv
```

Activate the environment:

**Windows**
```powershell
.venv\Scripts\activate
```

**macOS / Linux**
```bash
source .venv/bin/activate
```

Install Python packages and start Flask:

```bash
pip install -r backend/requirements.txt
python backend/app.py
```

The API runs at `http://127.0.0.1:5000`.

### 2. Start the frontend

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://127.0.0.1:5173`).
Vite forwards `/api` requests to the Flask backend at port 5000.

## Build the frontend

From the `frontend` directory:

```bash
npm run build
```

The production files are generated in `frontend/dist`. The Flask server can then
serve the built frontend and API together at `http://127.0.0.1:5000`.

## Data and safety

The SQLite database is created automatically in the root `data/` directory when
the backend starts. Sortiify scans only folders explicitly selected by the user.
Cleanup actions use recoverable quarantine where supported; permanent deletion
requires explicit confirmation.

## Main features

- Smart file organization and classification
- Exact and similarity-based duplicate detection
- Natural file explorer and filtering
- Smart cleanup and quarantine recovery
- Bulk file renaming
- Semantic bookmarks
- Storage analytics and reports
- Activity history and undo support
