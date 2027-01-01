<div align="center">

# KINGSIQ — AI-Powered Cricket Intelligence, Analytics & Match Prediction Platform

**Turn real team Excel workbooks into live analytical command centres, calibrated win-probability projections, role-specific player ratings, and grounded AI tactical dossiers.**

Generalized for **any cricket franchise or team** (editable name, code, home venue, and logo in Settings — defaulting to **Punjab Kings — PBKS**), paired with a preserved general-purpose **Excel Statistical BI Workbench**.

[![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=111827)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Recharts](https://img.shields.io/badge/Recharts-2.15-DC1E28?style=flat-square)](https://recharts.org)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-REST_API-111827?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![Python](https://img.shields.io/badge/Python-3.11+_%7C_FastAPI-3776AB?style=flat-square&logo=python&logoColor=white)](https://fastapi.tiangolo.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-14+-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Gemini AI](https://img.shields.io/badge/Google_Gemini-AI_Optional-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)](https://ai.google.dev)

<br />

**[Product Showcase](#-product-showcase)** · **[Capabilities](#-key-capabilities)** · **[Analytics Engine](#-how-the-analytics--prediction-engine-works)** · **[AI Modes](#-operating-modes-with-ai-vs-without-ai)** · **[Architecture](#-architecture)** · **[Quick Start](#-step-by-step-setup)** · **[Templates](#-excel-templates--master-team-workbook)** · **[API](#-api-overview)** · **[Security](#-security-hardening-highlights)** · **[Testing](#-testing)**

</div>

---

> **Video Walkthrough:** Watch the complete step-by-step guide on YouTube — **[How to Use KINGSIQ](https://youtu.be/0Hd-6dG-z0k)** (also embedded directly inside the app under **How to Use** and on the **Overview** dashboard).

---

## Product Showcase

All screenshots below were captured live in **PBKS Carbon Noir** dark theme using real imported team Excel workbooks (zero dummy or fabricated player stats).

### 1. Overview Command Centre
Roster health, stats coverage, saved XIs, active live match win-probability split bar, and squad role balance at a glance.

![KINGSIQ Overview Command Centre](docs/screenshots/01-overview-command-centre.png)

### 2. Pre-Match AI Intelligence & Hybrid ML Win Predictor
Calibrated win probabilities (`kingsiq-hybrid-ml-v1.0`), seeded **90% Monte Carlo confidence intervals**, data coverage & confidence indicators, and grounded **Gemini AI** tactical verdicts.

![KINGSIQ Pre-Match AI Intelligence & Win Predictor](docs/screenshots/02-pre-match-ai-predictor.png)

### 3. Opponent Analysis & 10-Axis Team Strength Radar
Side-by-side **10-axis dual radar**, advantage delta bars, real recorded head-to-head history, key player matchups, and tactical edges/weaknesses.

![KINGSIQ Opponent Analysis & 10-Axis Dual Radar](docs/screenshots/03-opponent-analysis-radar.png)

### 4. Live Match Centre & Win Probability Timeline
Manual ball-by-ball and over-by-over scoring with bidirectional innings switching, commentary stream, and real-time **DLS-inspired win-probability recalculation** across both innings.

![KINGSIQ Live Match Centre & Win Probability Timeline](docs/screenshots/06-live-match-centre-winprob.png)

<details>
<summary><strong>More Screens: Player Intelligence, Role Radar Trends &amp; Over-by-Over Manhattan</strong></summary>

<br />

#### Explainable Player Intelligence Profile
Role-specific `0–100` IQ Rating Gauge, transparent 5-factor weight breakdown, and verified headline metrics (explicitly showing `Data unavailable` where phase splits are not recorded).

![KINGSIQ Player Intelligence Profile](docs/screenshots/04-player-intelligence-profile.png)

#### Player Role Radar, Runs & Wickets, and Strike Rate / Economy Trends
Normalized skill radar, logged match-by-match runs & wickets output, and pace/containment consistency curves.

![KINGSIQ Player Radar Profile and Match Trends](docs/screenshots/05-player-radar-and-trends.png)

#### Over-by-Over Manhattan Chart (Innings-Scoped)
Clean 1-to-1 over-aligned run bars highlighting wicket overs in crimson, with innings switcher (`Inn 1` / `Inn 2`) and multi-over jump protection.

![KINGSIQ Live Match Centre Manhattan Chart](docs/screenshots/07-live-match-centre-manhattan.png)

</details>

---

## Key Capabilities

- **Generalized Team Branding (PBKS Default):** Customize your primary team name, code, home venue, and logo directly in **Settings** (with instant one-click restore to **Punjab Kings / PBKS**).
- **Master Team Excel Import Studio:** Upload a single all-in-one 5-sheet `.xlsx` / `.xls` workbook (`TeamInfo`, `Squad`, `PlayerStats`, `MatchLogs`, `HistoricalMatches`) — or individual sheets — with column mapping, duplicate detection, and non-destructive re-imports that preserve existing stats.
- **Zero Dummy Data Guarantee:** Unrecorded player metrics and phase splits display cleanly as `Data unavailable` rather than fabricated numbers.
- **Role-Specific Player Intelligence:** Separate explainable `0–100` rating models for **Batters**, **Wicket-Keepers**, **All-Rounders**, and **Bowlers**, complete with factor weights, skill radars, match-by-match runs/wickets bars, strike rate/economy trends, and form strips.
- **Interactive Squad Builder:** Construct and save validated Playing XIs + Impact Players with captain/vice-captain roles, role-coverage checks, and real-time balance scores.
- **Opponent Analysis & Real H2H:** Import any opposing franchise, compare XIs on a **10-axis dual radar**, inspect advantage deltas, surface key player matchups, and review real recorded head-to-head history.
- **Hybrid Pre-Match Prediction Engine:** Combines statistical team/player ratings with historical ML calibration, **seeded Monte Carlo 90% confidence intervals**, toss/venue/dew context, and phase-by-phase advantage checks.
- **Live Match Centre (No Paid Live API Needed):** Manual ball-by-ball keypad or fast over-by-over score entry, bidirectional **Innings 1 ↔ Innings 2** switcher, **Undo Last**, **Reset Innings**, **Delete Match**, live win-probability timeline, **Worm**, **Manhattan**, **CRR vs RRR**, boundary/dot breakdown, wicket phases, and tactical intelligence.
- **Grounded Gemini AI Analyst (Optional):** Interprets Python-computed metrics and probabilities — never invents stats — with automatic retry and multi-model Flash failover for `503` spikes.
- **Binary Report Exports:** Generate and export clean `.pdf`, `.xlsx`, and `.csv` reports (with formula-injection neutralization).
- **General Excel BI Workbench:** Preserved standalone analytics workspace for any Excel file (EDA, descriptive stats, correlations, outliers, anomaly checks, and 11 interactive charts).
- **Dual Theme Design System:** Purpose-built **PBKS Carbon Noir** (dark) and **Studio Light** themes with responsive desktop/tablet layouts.

---

## How the Analytics & Prediction Engine Works

1. **Data Integrity Layer (Excel → PostgreSQL):** Validates `.xlsx`/`.xls` files, parses comma numbers/percentages/dash placeholders, deduplicates logs & historical matches, and stores structured records inside an isolated `kingsiq` PostgreSQL schema.
2. **Role-Specific Ratings & Squad Balance (Python):** Computes explainable `0–100` ratings weighted per role (batting efficiency, strike-rate impact, power-hitting, consistency, economy, wicket-taking, keeping, and phase splits when present) and aggregates Playing XI strength & coverage scores.
3. **Hybrid Pre-Match Model + Monte Carlo CI (Python):** Pairs Layer-1 team-strength scoring (batting depth, bowling, form, balance, venue, toss, dew, H2H) with Layer-2 ML calibration when sufficient historical matches exist, outputting win probability, data coverage, confidence score, and a **90% Monte Carlo confidence interval**.
4. **Live DLS-Inspired In-Play Engine & Grounded AI:** Recalculates win probability on every manual score update using resources remaining, wickets in hand, target, CRR/RRR pressure, and match phase. When **With AI** mode is enabled, Gemini strictly interprets that structured JSON output to write executive verdicts and tactical guidance.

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
| Live Match Centre (Scoring, Worm, Manhattan, CRR/RRR, Undo, Delete) | Full | Full |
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

```mermaid
flowchart LR
    UI["React 18 + Vite UI<br/>(localhost:5173)"] <--> API["Node.js + Express API<br/>(localhost:5000)"]
    API <--> PY["Python FastAPI Engine<br/>Pandas · NumPy · SciPy · scikit-learn<br/>(127.0.0.1:8000)"]
    API <--> DB[("PostgreSQL<br/>kingsiq schema<br/>(localhost:5432)")]
    API -. "Optional (With AI mode)<br/>Grounded JSON only" .-> GEM["Google Gemini API<br/>(Flash auto-failover)"]
```

```text
KINGSIQ-26/
├── frontend/          # React 18 + TypeScript + Vite + Tailwind + Recharts (port 5173)
├── backend/           # Node.js + Express REST API + PostgreSQL + Gemini AI (port 5000)
├── analysis-engine/   # Python FastAPI + Pandas + NumPy + SciPy + scikit-learn + ReportLab (port 8000)
├── docs/screenshots/  # Verified product showcase screenshots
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
1. Start the app (see Running KINGSIQ below — `start-kingsiq.ps1` automatically copies `.env.example` to `.env` if missing; on macOS/Linux run `cp .env.example .env`).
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
| Settings, Branding & Credentials | `GET/PUT /api/cricket/settings` (team name, code, venue, AI mode), `POST/DELETE /api/cricket/settings/logo`, `GET /api/cricket/settings/logo-file`, *(loopback only)* `GET/PUT /api/cricket/settings/credentials`, `POST /api/cricket/settings/credentials/test-gemini`, `POST /api/cricket/settings/credentials/test-db`, `POST /api/cricket/settings/reset` |
| Dashboard & Search | `GET /api/cricket/dashboard`, `GET /api/cricket/search?q=` |
| Teams & Players | `/api/cricket/teams`, `/api/cricket/players`, `/api/cricket/players/:id/stats`, `/api/cricket/players/:id/logs`, `/api/cricket/players/compare` |
| Excel Imports & Templates | `POST /api/cricket/imports/team-file` (unified Master Team / inline uploader), `/api/cricket/imports/master-team/preview`, `/api/cricket/imports/squad/*`, `/api/cricket/imports/stats/*`, `/api/cricket/imports/historical-matches`, `/api/cricket/templates/:type` |
| Squads & Comparisons | `/api/cricket/squads/evaluate`, `/api/cricket/squads`, `/api/cricket/compare` |
| Predictions | `POST /api/cricket/predictions/pre-match` (includes Monte Carlo 90% CI & `phase_advantage`), `GET /api/cricket/predictions` |
| Live Match Centre | `/api/cricket/matches`, `DELETE /api/cricket/matches/:id`, `/:id/start`, `/:id/score-update`, `/:id/undo`, `/:id/reset-innings`, `/:id/switch-innings`, `/:id/complete`, `/:id/analytics` (incl. `worm_comparison`), `/:id/deep-analysis` |
| Gemini AI Analyst | `POST /api/cricket/ai/ask`, `POST /api/cricket/ai/explain-match`, `GET /api/cricket/ai/history` |
| Cricket Reports | `/api/cricket/reports`, `GET /api/cricket/reports/:id/export?format=pdf\|xlsx\|csv` |
| General Excel BI | `/api/workbooks/*`, `/api/sessions/*` (incl. AI summary/Q&A), `/api/reports/*` |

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

---

<div align="center">

Made with ❤️ by **[Deepinder Singh](https://deepindersingh.me)** · Powered by **Zanqir Technologies**

</div>
