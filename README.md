# JPM AI Quotation Library

Digitize. Analyze. Search. Compare.

```
frontend/    React + TypeScript + Tailwind (Charcoal + Gold light theme)
backend/     Spring Boot 3 (Java 17), JPA, Flyway, JWT, Swagger  — the main backend, sole writer to PostgreSQL
ai-service/  FastAPI: PDF/image processing, OCR, Claude Vision extraction (called only by the backend)
```

Flow: browser -> Spring Boot -> (store original, create job) -> Python AI service (render page, enhance, OCR, Claude)
-> validated JSON -> Spring Boot saves **draft** records -> a person reviews and approves.
Nothing extracted is trusted until a human approves it; unreadable values stay empty.

## Status (honest)

| Area | State |
|---|---|
| Database schema + Flyway (16 tables + audit) | done, migrated against real PostgreSQL in tests |
| Auth (JWT, roles, login rate limit), categories, books | done, tested |
| Upload (PDF/JPG/PNG), content sniffing, duplicate prevention, storage | done, tested |
| Async per-page processing, retry, recovery, multi-quotation pages, multi-page quotations | done, tested with a **test double** for the AI service |
| Python service: PDF render, blank/deskew/denoise, OCR hook, Claude tool-use, Pydantic validation | done, unit/API tested with a **stubbed Claude client** |
| Gemini as an alternative (`AI_PROVIDER=gemini`) | implemented, tested with a **stubbed HTTP client**; **not run live** (needs `GEMINI_API_KEY`) |
| Live Claude extraction | **not run** — needs `ANTHROPIC_API_KEY` (test in `ai-service/tests/test_live_claude.py` is skipped without it) |
| Tesseract OCR | wired, **not exercised** (binary not installed on the dev machine; installed in the Docker image) |
| Search (FTS + pg_trgm + normaliser "5T = 5 ton = five tonne") | done, tested on real PostgreSQL |
| Natural-language search | rule-based (year, price limits, lowest/highest); Claude query-assist not implemented |
| Rate history, comparison (CSV export), dashboard, reports (CSV) | done, tested |
| Excel / PDF report export, pgvector semantic search, S3 storage | **not implemented** (storage is behind an interface) |
| `/api/machines`, `/api/materials` | not implemented; `/api/items` gives distinct item names |
| Frontend connected to the real API | done: login (JWT), dashboard, categories, books, upload with live progress + retry, review screen (original page beside editable fields, Approve / Save draft / Retry AI / Reject), review queue, search with filters + paging, rate history, comparison, reports. Checked in a real browser against the running backend; no automated UI tests yet |
| Docker builds / compose, Vercel / Koyeb deploy | files written, **not built or run** (no Docker on the dev machine) |

## Run locally without PostgreSQL or Docker (development only)

```
cd backend
mvn test-compile dependency:build-classpath -Dmdep.outputFile=target/cp.txt -Dmdep.includeScope=test
java -Ddev.dir=../data -cp "target/classes;target/test-classes;$(cat target/cp.txt)" com.jpm.quotation.DevRunner
```
Starts the real backend on an embedded PostgreSQL (data kept in `data/`), admin / `Admin-Password-1` unless `ADMIN_USERNAME` / `ADMIN_PASSWORD` are set.
It talks to the real AI service. Set `DEV_FAKE_AI=1` to use canned test fixtures instead; those results are **not read from your documents**, so use that only to look at the screens.
Then `cd frontend && npm run dev` (proxies `/api` to port 8080) and open http://localhost:5173.

## Run locally (normal)

1. PostgreSQL 16 database `jpm_quotations`.
2. AI service: `cd ai-service && python -m venv .venv && .venv/Scripts/pip install -r requirements-dev.txt`
   set `INTERNAL_TOKEN`, `ANTHROPIC_API_KEY`; `uvicorn app.main:app --port 8001`
3. Backend: copy `backend/.env.example` values into the environment (`JWT_SECRET`, `DB_*`, `ADMIN_*`, `AI_*`), then `mvn spring-boot:run`.
   Swagger UI: http://localhost:8080/swagger-ui.html
4. Frontend: `cd frontend && npm install && npm run dev`

Or: `cp .env.example .env`, fill it in, `docker compose up --build`.

## Tests

- `cd backend && mvn test` — 14 tests; starts a real embedded PostgreSQL (no Docker needed).
- `cd ai-service && python -m pytest` — 23 tests (+1 live test when `ANTHROPIC_API_KEY` is set).
- `cd frontend && npm run build` — type-check + build.

## Neon (hosted PostgreSQL)

`neon init` + `neon deploy` link this repo to the Neon project and `neon env pull` writes `DATABASE_URL` / `DATABASE_URL_UNPOOLED` to `.env.local` (git-ignored).
`python backend/scripts/neon_env.py` converts them to the backend's JDBC variables (`DB_URL`, `DB_USER`, `DB_PASSWORD` for the pooled URL, `SPRING_FLYWAY_*` for the direct URL used by migrations).
Flyway creates the schema on the first start. For production set those variables on the backend host (Koyeb) and use your own `ADMIN_PASSWORD`.
Verified: the full flow (login, upload, Gemini extraction, search, page image) against a temporary Neon branch. Uploaded files are not stored in Neon: they use `STORAGE_TYPE` (local disk or an S3-compatible bucket such as R2).

## Deployment

- **Frontend (Vercel):** root `frontend/`, build `npm run build`, output `dist`, env `VITE_API_BASE_URL=https://<backend>`. `vercel.json` handles SPA routing.
- **Backend (Koyeb / Render):** Docker, root `backend/`, port 8080, health `/actuator/health`. Set the variables in `backend/.env.example`. File storage is local disk — mount a persistent volume at `/data/storage` (or add an S3 implementation of `FileStorage`).
- **AI service:** Docker, root `ai-service/`, port 8001, health `/health`. Keep it private (only the backend should reach it). Set `INTERNAL_TOKEN`, `ANTHROPIC_API_KEY`.
- **Database:** managed PostgreSQL 16 with the `pg_trgm` extension allowed (the first migration runs `CREATE EXTENSION`). Flyway migrates on startup.
- Secrets (JWT, DB password, Claude key, internal token) are environment variables only.
# Qoutation-
