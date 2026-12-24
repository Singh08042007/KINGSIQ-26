# KINGSIQ — Punjab Kings Cricket Intelligence, Analytics & Match Prediction Platform

**KINGSIQ** is a full-stack **Punjab Kings (PBKS)** cricket analytics, squad intelligence, match prediction, and live win-probability platform — built alongside a preserved general-purpose **Excel Statistical BI Workbench**.

Every cricket metric, role-specific player rating, squad balance score, pre-match probability (with seeded Monte Carlo 90% confidence intervals), live DLS-inspired win probability, Worm/Manhattan chart, and binary export (`.pdf`, `.xlsx`, `.csv`) is computed by the Python analytics microservice, persisted in an isolated PostgreSQL `kingsiq` schema, and optionally enhanced with strictly grounded **Gemini AI** tactical narratives.

> **Video Walkthrough:** Watch the complete step-by-step guide on YouTube: [How to Use KINGSIQ](https://youtu.be/0Hd-6dG-z0k) (also embedded directly inside the app under **How to Use** and on the **Overview** dashboard).

---

## Operating Modes: With AI vs Without AI

KINGSIQ supports instant switching between **With AI** and **Without AI** modes directly from the **Top Bar** toggle or **Settings → Operating Mode** (persisted in both PostgreSQL and root `.env`).

| Capability | Without AI Mode (`without_ai`) | With AI Mode (`with_ai`) |
| --- | :---: | :---: |
| Squad Management, Roster & Match Logs | Full | Full |
| Excel Imports, Master Team Workbook & Safe Re-imports | Full | Full |
| Player Ratings, Role Analysis, Comparisons & Radar Charts | Full | Full |
| Squad Builder & XI Balance Evaluation | Full | Full |
| Pre-Match Win Probability, Monte Carlo 90% CI & Phase Advantage | Full | Full |
| Live Match Centre (Scoring, Worm, Manhattan, CRR/RRR, Undo) | Full | Full |
| General Excel BI Workbench (EDA, Correlations, Outliers, 11 Charts) | Full | Full |
| Binary Report Exports (`.pdf`, `.xlsx`, `.csv`) | Full | Full |
| Gemini Cricket Analyst Chat (`/ai/ask`) | Locked (`403`) | Unlocked |
| AI Match Explanation & Deep AI Analysis | Locked (`403`) | Unlocked |
| Pre-Match AI Narrative | Skipped (`locked`) | Unlocked |
| General Excel BI AI Summary & Q&A | Locked (`403`) | Unlocked |
| External Calls to Gemini API | **Zero** | Grounded JSON only |

> When locked in `without_ai` mode, all AI routes return HTTP `403` with `code: "AI_MODE_DISABLED"`, and the backend Gemini client double-guards internally so zero outbound LLM requests are made.

---

## Architecture

```text
KINGSIQ-26/
├── frontend/          # React 18 + TypeScript + Vite + Tailwind + Recharts (port 5173)
├── backend/           # Node.js + Express REST API + PostgreSQL + Gemini AI (port 5000)
├── analysis-engine/   # Python FastAPI + Pandas + NumPy + SciPy + Scikit-learn + ReportLab (port 8000)
├── uploads/           # Validated Excel uploads & branding logo (gitignored)
├── temp/cache/        # Parquet caches for fast general Excel BI queries (gitignored)
├── .env.example       # Safe placeholder environment template
└── start-kingsiq.ps1  # Windows one-command launcher (auto-creates .env on fresh clone)
```

---

## Prerequisites

- **Node.js** `20+` (tested on v24)
- **Python** `3.11+` (tested on 3.13)
- **PostgreSQL** `14+` running locally or remotely
- **Gemini API key** *(optional — required only for `with_ai` mode)*

---

## Step-by-Step Setup

### 1. Clone the Repository

```bash
git clone https://github.com/Singh08042007/KINGSIQ-26.git
cd KINGSIQ-26
```

### 2. Create the PostgreSQL Database

Create an empty database named `KINGSIQ-26` (using `psql`, `pgAdmin 4`, or your preferred PostgreSQL tool):

```sql
CREATE DATABASE "KINGSIQ-26";
```

> Migrations create and manage an isolated `kingsiq` schema (`CREATE SCHEMA IF NOT EXISTS kingsiq`) and never modify or drop existing `public` tables.

### 3. Install Dependencies

#### Python Analysis & Cricket Engine

**Windows (PowerShell):**
```powershell
python -m venv analysis-engine\.venv
analysis-engine\.venv\Scripts\python.exe -m pip install -r analysis-engine\requirements.txt
```

**macOS / Linux:**
```bash
python3 -m venv analysis-engine/.venv
analysis-engine/.venv/bin/python -m pip install -r analysis-engine/requirements.txt
```

#### Node.js Backend

```bash
cd backend
npm install
cd ..
```

#### React Frontend

```bash
cd frontend
npm install
cd ..
```

### 4. Configure Credentials

You can configure KINGSIQ in either of two ways:

#### Option A — Dynamically in the UI (Recommended)
1. Start the app (see step 6 — `start-kingsiq.ps1` automatically copies `.env.example` to `.env` if missing; on macOS/Linux run `cp .env.example .env`).
2. Open **`http://localhost:5173/settings#credentials`** (**Settings → Credentials & Environment**).
3. Enter your PostgreSQL connection details and click **Test DB Connection** to verify database access and schema status.
4. *(Optional)* Enter your **Gemini API Key**, click **Verify Key & Fetch Models** to populate supported Flash models and check latency, and select your preferred model.
5. Click **Save Credentials Live** — updates root `.env` atomically and hot-reloads the backend pool & Gemini client without restarting.

> Credential endpoints are strictly restricted to loopback requests (`127.0.0.1` / `::1`) and never return raw secrets or store them in browser `localStorage`.

#### Option B — Edit Root `.env` Manually

Copy `.env.example` to `.env`:

```powershell
# Windows (PowerShell)
Copy-Item .env.example .env
```
```bash
# macOS / Linux
cp .env.example .env
```

Update the values in `.env`:

```env
NODE_ENV=development
PORT=5000
FRONTEND_URL=http://localhost:5173

# 'with_ai' | 'without_ai'
AI_MODE=without_ai

# Gemini AI (optional)
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_FALLBACK_MODELS=gemini-3.1-flash-lite,gemini-3-flash-preview,gemini-flash-lite-latest
GEMINI_TIMEOUT_MS=20000

# PostgreSQL
DB_HOST=localhost
DB_PORT=5432
DB_NAME=KINGSIQ-26
DB_USER=postgres
DB_PASSWORD=YOUR_POSTGRES_PASSWORD

# Python Analysis Service
PYTHON_HOST=127.0.0.1
PYTHON_PORT=8000
INTERNAL_API_SECRET=

# File Upload & Storage
MAX_FILE_SIZE_MB=100
ALLOWED_FILE_EXTENSIONS=xlsx,xls
UPLOAD_DIR=./uploads
TEMP_DIR=./temp
```

### 5. Run Database Migrations

Once PostgreSQL credentials are set:

```bash
cd backend
npm run db:inspect   # Read-only inspection of existing schemas & tables
npm run db:migrate   # Idempotently ensures isolated `kingsiq` schema, all 18 tables & 10 IPL teams
cd ..
```

### 6. Getting a Gemini API Key *(Optional)*

1. Visit [Google AI Studio](https://aistudio.google.com/app/apikey) and sign in with your Google account.
2. Click **Create API key** and copy the generated key.
3. Paste it into **Settings → Credentials & Environment** (or `GEMINI_API_KEY` in `.env`).
4. Click **Verify Key & Fetch Models** to test connectivity, view latency, and pick an available Flash model.
5. Switch **Operating Mode** to **With AI** in Settings or the Top Bar.

---

## Running KINGSIQ

### Option 1 — One-Command Launch (Windows PowerShell)

```powershell
.\start-kingsiq.ps1
```

On first run, `start-kingsiq.ps1` automatically creates `.env` from `.env.example`, verifies installed dependencies, spawns all 3 services in dedicated terminal windows, and polls health checks.

### Option 2 — Manual Launch (3 Terminals — Windows / macOS / Linux)

**Terminal 1 — Python Cricket & Excel Analysis Engine:**
```powershell
# Windows
cd analysis-engine
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
```bash
# macOS / Linux
cd analysis-engine
./.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Node.js Express Backend:**
```bash
cd backend
npm start
```

**Terminal 3 — React Vite Frontend:**
```bash
cd frontend
npm run dev
```

### Service URLs
- **Frontend UI:** `http://localhost:5173`
- **Backend Health:** `http://localhost:5000/api/health`
- **Cricket Dashboard API:** `http://localhost:5000/api/cricket/dashboard`
- **Python Engine Health:** `http://127.0.0.1:8000/health`

---

## Security Hardening Highlights

- **Loopback-Only Credential & Reset APIs:** `/api/cricket/settings/credentials*` and system reset routes enforce `requireLocalRequest` (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`), returning HTTP `403` to non-local callers.
- **Masked Secrets & Safe `.env` Writer:** Secrets are never returned raw by any API, never logged, and never persisted in `localStorage`. The atomic `.env` updater enforces a strict key allowlist and strips `\r`, `\n`, and `\0` to block newline injection.
- **Hard AI Mode Lock:** In `without_ai` mode, all LLM endpoints return `403 AI_MODE_DISABLED` and `geminiClient` blocks outbound requests internally.
- **Excel / CSV Formula-Injection Protection:** Exported `.csv` and `.xlsx` cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are safely neutralized (prefix `'`) while keeping genuine numeric values and negative numeric strings intact.
- **Strict Path Confinement (Python):** `resolve_input_path` restricts file reads to configured `UPLOAD_DIR` and `TEMP_DIR`, blocking path traversal and arbitrary filesystem reads.
- **Explicit CORS Allowlist & `INTERNAL_API_SECRET`:** The Python microservice restricts CORS to explicit local origins (plus `FRONTEND_URL`) and enforces the `X-Internal-Secret` header on all non-`/health` routes whenever `INTERNAL_API_SECRET` is configured.
- **Hardened HTTP & Upload Security:** Express disables `x-powered-by`, applies hardened Helmet headers (`no-referrer`, `frameguard: deny`) and rate limiting, validates Excel uploads via extension allowlist, size limit, and magic bytes, filters SVG scripts for logos, and cleans up rejected files immediately.
- **No Traceback Leaks:** Unhandled Python exceptions log stack traces server-side only and never expose internals in HTTP responses.
- **Non-Destructive Additive DB Schema:** Migrations only use `CREATE SCHEMA IF NOT EXISTS kingsiq` and `CREATE TABLE IF NOT EXISTS kingsiq.*` — never dropping existing tables or touching `public`.

---

## Excel Templates & Master Team Workbook

Download structured, zero-dummy-data `.xlsx` templates directly from the **Excel Import Studio** UI or via `GET /api/cricket/templates/:type`:

| Template Type | Purpose |
| --- | --- |
| `master_team` | All-in-one Master Team Workbook with 5 data sheets (`TeamInfo`, `Squad`, `PlayerStats` [52 cols], `MatchLogs`, `HistoricalMatches`) + `Instructions & Schema` guide |
| `squad` | Team roster metadata (name, role, designation, nationality, batting/bowling styles, availability) |
| `player_stats` | Full 52-column batting, bowling, fielding, phase (PP/Middle/Death), and matchup splits |
| `match_logs` | Match-by-match performance logs for consistency and form trend calculations |
| `historical_matches` | Past match results for genuine H2H records and ML prediction calibration |

**Data Integrity Guarantees:**
- **No invented statistics:** Players without stats return `data_status: "unavailable"`.
- **Safe re-imports:** Re-importing a squad-only sheet updates player metadata without wiping existing `player_stats` or `player_match_logs`.
- **Robust Excel parsing:** Handles comma-formatted numbers (`1,245`), percentage strings (`145.2%`), dash/NA placeholders (`—`, `N/A`), duplicate headers, and leading blank/title rows.

---

## API Overview

| Group | Base / Endpoints |
| --- | --- |
| Health & Status | `GET /api/health` (includes `services.gemini.{ok, configured, model, fallback_models, ai_mode, locked}`) |
| Settings & Credentials | `GET/PUT /api/cricket/settings`, `POST/DELETE /api/cricket/settings/logo`, `GET /api/cricket/settings/logo-file`, *(loopback only)* `GET/PUT /api/cricket/settings/credentials`, `POST /api/cricket/settings/credentials/test-gemini`, `POST /api/cricket/settings/credentials/test-db` |
| Dashboard & Search | `GET /api/cricket/dashboard`, `GET /api/cricket/search?q=` |
| Teams & Players | `/api/cricket/teams`, `/api/cricket/players`, `/api/cricket/players/:id/stats`, `/api/cricket/players/:id/logs`, `/api/cricket/players/compare` |
| Excel Imports & Templates | `/api/cricket/imports/squad/*`, `/api/cricket/imports/stats/*`, `/api/cricket/imports/historical-matches`, `/api/cricket/templates/:type` |
| Squads & Comparisons | `/api/cricket/squads/evaluate`, `/api/cricket/squads`, `/api/cricket/compare` |
| Predictions | `POST /api/cricket/predictions/pre-match` (includes Monte Carlo 90% CI & `phase_advantage`), `GET /api/cricket/predictions` |
| Live Match Centre | `/api/cricket/matches`, `/:id/start`, `/:id/score-update`, `/:id/undo`, `/:id/switch-innings`, `/:id/complete`, `/:id/analytics` (incl. `worm_comparison`), `/:id/deep-analysis` |
| Gemini AI Analyst | `POST /api/cricket/ai/ask`, `POST /api/cricket/ai/explain-match`, `GET /api/cricket/ai/history` |
| Cricket Reports | `/api/cricket/reports`, `GET /api/cricket/reports/:id/export?format=pdf\|xlsx\|csv` |
| General Excel BI | `/api/workbooks/*`, `/api/sessions/*` (incl. AI summary/Q&A), `/api/reports/*` |

---

## Testing

**Python Analysis & Cricket Engine (pytest):**
```powershell
# Windows
analysis-engine\.venv\Scripts\python.exe -m pytest analysis-engine\tests -q
```
```bash
# macOS / Linux
analysis-engine/.venv/bin/python -m pytest analysis-engine/tests -q
```

**Node.js Backend:**
```bash
cd backend
npm test
```

**Frontend Type-Check & Production Build:**
```bash
cd frontend
npm run build
```

---

## Troubleshooting

- **PostgreSQL connection failed on startup:** Verify PostgreSQL is running, the `KINGSIQ-26` database exists, and credentials match via **Settings → Credentials & Environment → Test DB Connection** (or `cd backend && npm run db:inspect`).
- **Python engine unreachable (`ECONNREFUSED 127.0.0.1:8000`):** Ensure Terminal 1 is running `uvicorn app.main:app --host 127.0.0.1 --port 8000` and `PYTHON_HOST`/`PYTHON_PORT` match root `.env`.
- **`403 Forbidden` on `/api/cricket/settings/credentials`:** Credential APIs allow loopback requests only (`127.0.0.1` / `::1`). Access the UI from `http://localhost:5173` on the host machine.
- **`403 Forbidden` with `INTERNAL_API_SECRET`:** Ensure both Node and Python load the same root `.env` and restart the Python service after changing `INTERNAL_API_SECRET`.
- **`403 AI_MODE_DISABLED`:** Expected in `without_ai` mode. Switch to **With AI** in the Top Bar or **Settings → Operating Mode** once a valid `GEMINI_API_KEY` is configured.
- **Gemini model/quota errors:** Open **Settings → Credentials & Environment**, click **Verify Key & Fetch Models**, and select one of the returned active Flash models.
- **Windows launcher stops immediately:** Ensure `analysis-engine\.venv`, `backend\node_modules`, and `frontend\node_modules` exist (see Step 3). If PowerShell blocks script execution, run `powershell -ExecutionPolicy Bypass -File .\start-kingsiq.ps1`.
