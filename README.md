# Job Hunt CRM

A personal, local-first CRM for running a job search. Django REST API + React SPA, shipped as a Docker Compose stack with SQLite storage.

It is built for one person on one machine. What it does:

- **Applications pipeline** with editable statuses, sources and stages, a board view, and in-app reminders for applications with no contact for N days (default 14, configurable in **Settings**).
- **Contacts and companies**, with a timeline of events (CV sent, calls, interviews) per application and per contact, and file attachments (PDF, images, TXT, DOCX).
- **Prospects**: companies or people you target before an application exists, convertible into an application.
- **Resume**: a master profile plus tailored CV variants, printable to PDF from the browser.
- **Metrics dashboard** with counts per status, weekly activity and KPIs.
- **Opportunities inbox**: fetches job postings from Get on Board and, optionally, LinkedIn jobs and LinkedIn hiring posts (through Apify), scores them against your master CV and lets you apply, save or dismiss.
- **AI assistant** (optional): a chat bubble that searches and edits your CRM data through Claude.
- **Content module**: projects, accounts and publications tracking with CSV export.
- **Usage tracking**: Claude token usage and cost, per model price list.
- UI in English and Spanish.

Stack: Django 5 + Django REST Framework + SQLite (Python 3.12, managed with [uv](https://docs.astral.sh/uv/)); React 19 + TypeScript + Vite + TanStack Query + Tailwind CSS v4; gunicorn and nginx in Docker.

> **Security note.** The API has **no authentication by design** (`AllowAny` in `backend/config/settings.py`). Docker Compose publishes the app on `127.0.0.1` only. Do not expose it to a network or the internet without putting authentication in front of it: anyone who can reach it can read and change all data and uploaded files, and spend your API credit.

## Why this project exists

It started as a single dashboard to keep track of where I had applied. After enough applications across LinkedIn and job boards, I lost track of who I had written to, what I had sent and which threads were waiting on me. The core problem was organization, not volume.

The dashboard grew into a pipeline, then into contacts, follow-up reminders and outreach to companies that had not published a posting. Once the data lived in one place, an AI assistant became useful: it has the context of each application, so it can help draft emails and messages, or tailor a CV variant to a specific offer, instead of starting from a blank page every time.

Using it also changed how I search. Recording why each posting was dismissed showed that most of the offers I was discarding failed on hard requirements (language level, years of experience, location) rather than on skills or stack. On job boards, location was the most common blocker. That turned the inbox from "read everything" into explicit filters, and made it clear where effort pays off.

It runs locally, without authentication, on purpose: it was built as a personal tool for one user on one machine, not as a product. The AI features are optional and exist to reduce friction, not to automate the search away.

## Try it with demo data

`backend/fixtures/demo.json` holds fictional companies, contacts, applications and events, so you can explore the app without typing anything.

With Docker (empty database only, never use it for real data):

```bash
LOAD_DEMO=1 docker compose up -d --build     # PowerShell: $env:LOAD_DEMO=1; docker compose up -d --build
```

Without Docker:

```bash
uv run --directory backend python manage.py migrate
uv run --directory backend python manage.py loaddata demo
```

## Quick start (Docker)

Requirements: Docker with Compose v2.

```bash
git clone https://github.com/leanrios97/job-hunt-crm.git
cd job-hunt-crm
cp .env.example .env     # then set DJANGO_SECRET_KEY in it (required, see below)
python -c "import secrets; print(secrets.token_urlsafe(50))"   # paste the output as DJANGO_SECRET_KEY
docker compose up -d --build
```

`DJANGO_SECRET_KEY` is the only required variable. It must live in the root `.env` (next to `docker-compose.yml`), not in `backend/.env`: compose's `environment:` block takes precedence over `env_file`, and the `backup` service does not read `backend/.env`. Without it, `docker compose` refuses to start; with a placeholder, `django-insecure-...` or shorter-than-50-character value, the backend refuses to start (`DJANGO_ENV=production`). Changing it later only logs you out of the Django admin.

Open <http://localhost:8080> (host port is `FRONTEND_PORT`, default `8080`).

On start the backend container automatically:

1. snapshots the database into `backups/auto/pre-migrate/`, but only when unapplied migrations exist and a database file already exists;
2. applies migrations;
3. creates a blank master profile, only if the database is empty (fictional demo data is loaded only with `LOAD_DEMO=1`, see [Try it with demo data](#try-it-with-demo-data)).

The app itself has no login, so there is no first user to create. A superuser is only needed for the Django admin at `/admin/`:

```bash
docker compose exec backend python manage.py createsuperuser
```

| Service | Role |
| --- | --- |
| `frontend` | nginx serving the built SPA on `127.0.0.1:${FRONTEND_PORT:-8080}`; proxies `/api/`, `/admin/`, `/static/` to the backend |
| `backend` | Django on gunicorn, internal port 8000 (not published) |
| `backup` | daily SQLite and uploads backup to `./backups/auto` |
| `scheduler` | runs the opportunities search when it is due (checked hourly) |

Secrets such as `ANTHROPIC_API_KEY` and `APIFY_TOKEN` go in `backend/.env` (git-ignored, loaded by the backend and scheduler containers, optional). Non-secret overrides go in the root `.env`.

### Stop, restart, reset

```bash
docker compose stop              # stop, keep everything
docker compose up -d             # start again
docker compose down              # remove containers, KEEP data
docker compose logs -f backend   # follow logs (also: backup, scheduler, frontend)
```

All data lives in the named volume `crm-data` (mounted at `/data`). **`docker compose down -v` deletes that volume and every record you have.** Take a backup first (see [Data, backups and upgrades](#data-backups-and-upgrades)).

## Local development (without Docker)

Requirements: [uv](https://docs.astral.sh/uv/) (it provisions Python 3.12, see `backend/.python-version`) and Node.js 20+ (the Docker build uses Node 22).

### Backend

```bash
uv sync --directory backend
uv run --directory backend python manage.py migrate
uv run --directory backend python manage.py loaddata demo      # optional fictional demo data
uv run --directory backend python manage.py runserver 127.0.0.1:8000
```

These commands are identical on Windows PowerShell and macOS/Linux. `uv run` uses `backend/.venv` automatically; if you prefer to activate it yourself:

```powershell
backend\.venv\Scripts\Activate.ps1     # Windows PowerShell
```

```bash
source backend/.venv/bin/activate      # macOS / Linux
```

To load keys from `backend/.env` in development (path is relative to `--directory`):

```bash
uv run --directory backend --env-file .env python manage.py runserver 127.0.0.1:8000
```

Without `DJANGO_ENV`, the backend runs as `development` with `backend/db.sqlite3`. `reset_dev_db` rebuilds that file (blank profile + demo data), and refuses to run when `DJANGO_ENV=production`:

```bash
uv run --directory backend python manage.py reset_dev_db --yes
```

If `uv` fails with `invalid peer certificate: UnknownIssuer` behind a TLS-intercepting proxy, add `--system-certs` or set `UV_SYSTEM_CERTS=1`.

### Frontend

```bash
npm install --prefix frontend
npm run dev --prefix frontend
```

Open <http://localhost:5173>. The Vite dev server proxies `/api` to `http://127.0.0.1:8000` (`frontend/vite.config.ts`), so the backend must be running.

### Run the fetch manually

```bash
uv run --directory backend python manage.py fetch_opportunities            # search now
uv run --directory backend python manage.py fetch_opportunities --if-due   # only if a run is due
```

## Configuration

All variables are optional. In Docker, put non-secret values in the root `.env` (see `.env.example`) and secrets in `backend/.env`. `DJANGO_SECRET_KEY` is the exception: it is required in Docker and goes in the root `.env`. Variables read at startup need a restart of the backend **and** the scheduler.

### Core

| Variable | Default | What it does |
| --- | --- | --- |
| `DJANGO_SECRET_KEY` | insecure placeholder locally; **required** in Docker | Django secret key. In production (`DJANGO_ENV=production`) the backend refuses to start if it is missing, a published placeholder, starts with `django-insecure-`, or is shorter than 50 characters. Generate one with `python -c "import secrets; print(secrets.token_urlsafe(50))"`. |
| `DJANGO_DEBUG` | `1` locally, `0` in Docker | Debug mode. |
| `DJANGO_ALLOWED_HOSTS` | `127.0.0.1,localhost` (Docker adds `backend`) | Allowed `Host` headers. |
| `CSRF_TRUSTED_ORIGINS` | `http://localhost:8080,http://127.0.0.1:8080` | Must include the URL you open in the browser, or admin logins fail. |
| `FRONTEND_PORT` | `8080` | Host port of the app (Docker). Update `CSRF_TRUSTED_ORIGINS` if you change it. |
| `DJANGO_TIME_ZONE` | `America/Argentina/Cordoba` | IANA zone used for "today", due dates and stale days. Set it to where you live. |
| `DJANGO_ENV` | `development` (Docker: `production`) | Selects dev vs production behaviour (for example `reset_dev_db` refuses production). |
| `LOAD_DEMO` | `0` | `1` loads fictional demo data into an empty database on first start. |
| `ASSISTANT_RATE_LIMIT` | `20/min` | Chat messages per client. |
| `ATTACHMENTS_RATE_LIMIT` | `30/min` | Uploads per client. |
| `RULES_RATE_LIMIT` | `20/min` | Opportunity rule preview, apply and undo requests per client. |
| `PREFERENCES_WRITE_RATE_LIMIT` | `30/min` | Opportunity preference writes per client. |

### Database, data paths and backups

| Variable | Default | What it does |
| --- | --- | --- |
| `SQLITE_PATH` | `backend/db.sqlite3` (Docker: `/data/db.sqlite3`) | CRM database file. |
| `ASSISTANT_DB_PATH` | `assistant.sqlite3` next to the database | Assistant conversation checkpoints. |
| `DJANGO_MEDIA_ROOT` | `media/` next to the database (Docker: `/data/media`) | Uploaded files. |
| `BACKUP_DIR` | `backend/backups` (Docker: `/backups`) | Destination of `backup_db`. |
| `BACKUP_KEEP` | `14` | Backups to keep. |
| `BACKUP_INTERVAL_SECONDS` | `86400` | Time between backup runs. |
| `PRE_MIGRATE_BACKUP_KEEP` | `5` | Pre-migration snapshots to keep. |

### AI assistant and analysis (optional)

| Variable | Default | What it does |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | empty | Enables the assistant, opportunity analysis and content AI. Without it the chat bubble shows "not configured" and the rest of the app works. (`ANTHROPIC_AUTH_TOKEN` is also accepted by the assistant.) |
| `OPPORTUNITY_AI_MODEL` | `claude-haiku-5-5` | Model for on-demand opportunity analysis. |
| `OPPORTUNITY_AI_DAILY_USD_CAP` | `0.50` | Daily USD cap for opportunity analysis. |
| `CONTENT_AI_MODEL` | `claude-haiku-5-5` | Model for the content module. |
| `CONTENT_AI_DAILY_USD_CAP` | `0.50` | Daily USD cap for the content module. |

The assistant chat itself uses `claude-sonnet-5-5` (fixed in `backend/assistant/llm.py`).

### Opportunities: Get on Board and LinkedIn via Apify

Get on Board needs no key. LinkedIn jobs and posts need `APIFY_TOKEN`; **without it both LinkedIn sources are skipped silently**. Full semantics and cost rationale: [docs/features/opportunities.md](docs/features/opportunities.md).

| Variable | Default | What it does |
| --- | --- | --- |
| `APIFY_TOKEN` | empty | Apify API token. Put it in `backend/.env`. |
| `OPPORTUNITY_FETCH_INTERVAL_HOURS` | `24` | Minimum time between successful scheduled runs. |
| `OPPORTUNITY_MAX_AGE_DAYS` | `7` | Recency window for listing postings. |
| `OPPORTUNITY_RUN_STALE_MINUTES` | `15` | A run still open after this long was killed and is closed as stale. |
| `SCHEDULER_CHECK_SECONDS` | `3600` | How often the scheduler checks whether a run is due. |
| `APIFY_RUN_TIMEOUT_SECONDS` | `150` | Seconds per source in a "Search now" request. |
| `APIFY_SCHEDULED_TIMEOUT_SECONDS` | `600` | Seconds of a scheduled LinkedIn jobs run. |
| `APIFY_KEYWORD_TIMEOUT_SECONDS` | `120` | Cap per keyword (jobs) and wait of a scheduled posts run. |
| `APIFY_FAILURE_BACKOFF_MINUTES` | `180` | Wait before retrying a run that returned nothing. |
| `APIFY_MANUAL_COOLDOWN_MINUTES` | `60` | Minimum gap between manual runs of a source. |
| `APIFY_MAX_KEYWORDS_PER_RUN` | `5` | LinkedIn jobs: keywords per run (each is a paid actor run). |
| `APIFY_LINKEDIN_LIMIT` | `50` | LinkedIn jobs requested per keyword. |
| `APIFY_MAX_ITEMS_PER_MONTH` | `8000` | LinkedIn jobs: billed items per calendar month. |
| `APIFY_POSTS_ENABLED` | `1` | `0` turns the hiring-posts source off. |
| `APIFY_POSTS_PER_QUERY` | `10` | Posts requested per query. |
| `APIFY_POSTS_MAX_QUERIES` | `4` | Queries per run. |
| `APIFY_POSTS_MAX_ANALYSES_PER_RUN` | `40` | Claude readings of posts per run. |
| `APIFY_POSTS_MAX_ITEMS_PER_MONTH` | `1500` | Billed posts per calendar month. |
| `APIFY_MONTHLY_BUDGET_USD` | `4.5` | USD budget shared by both Apify sources. |
| `APIFY_PRICE_LINKEDIN_JOB_USD` | `0.0004` | Price per job, to turn billed items into spend. |
| `APIFY_PRICE_LINKEDIN_POST_USD` | `0.002` | Price per post. |

The follow-up threshold (stale days) is not an environment variable: change it in the app under **Settings**.

## Running the tests

Backend (pytest + pytest-django, config in `backend/pyproject.toml`):

```bash
uv run --directory backend pytest                                  # everything
uv run --directory backend pytest opportunities                    # one app
uv run --directory backend pytest tracker/tests/test_fixtures.py   # one file
uv run --directory backend pytest -k "stale"                       # by name
uv run --directory backend python manage.py check
```

Paths are relative to `backend/` because of `--directory`. Tests use a throwaway database, never your data.

Frontend (Vitest, oxlint, TypeScript):

```bash
npm test --prefix frontend            # vitest run
npm run test:watch --prefix frontend
npm run lint --prefix frontend        # oxlint
npm run build --prefix frontend       # tsc -b && vite build (type check + bundle)
```

## Scheduled fetching

The `scheduler` container runs `backend/scheduler-loop.sh`: every `SCHEDULER_CHECK_SECONDS` (default 1 hour) it runs `python manage.py fetch_opportunities --if-due`. The command decides whether a run is due (daily search enabled in the inbox preferences, no successful run in the last interval, retry backoff elapsed), so restarts never cause extra runs. It never migrates; the backend does that first.

```bash
docker compose logs -f scheduler
docker compose exec scheduler python manage.py fetch_opportunities   # manual run now
```

Cost note: Get on Board is free. LinkedIn sources run on Apify, which bills per item; the free plan includes a small monthly credit. Spending is bounded by `APIFY_MONTHLY_BUDGET_USD` plus the per-run and per-month item caps above. Keep the budget under your own Apify plan, since Apify bills on its own period.

## Data, backups and upgrades

- **Database:** SQLite at `/data/db.sqlite3` in the `crm-data` volume (Docker) or `backend/db.sqlite3` (local development). Assistant threads are in `assistant.sqlite3` next to it; uploads in `media/`.
- **Automatic backups:** the `backup` service copies the database (SQLite online backup API, integrity-checked, named `db-YYYYMMDD-HHMMSS.sqlite3`) to `./backups/auto/` at start and every 24 h, keeping the newest `BACKUP_KEEP`. New uploads are copied to `./backups/auto/media/` and never deleted there. `assistant.sqlite3` is **not** backed up.
- **Migrations run automatically** on backend start. If any are pending, a snapshot goes to `./backups/auto/pre-migrate/` first; if that snapshot fails the backend does not start.
- **Manual backup:** `docker compose exec backup python manage.py backup_db`

Restore (replaces all current data). Run from the repository root; the host path must be absolute:

```bash
# 1. Stop writers
docker compose stop backend backup

# 2. Restore the database file
docker compose run --rm --no-deps -v "$(pwd)/backups/auto:/restore:ro" --entrypoint sh backend \
  -c 'cp /restore/db-YYYYMMDD-HHMMSS.sqlite3 /data/db.sqlite3 && rm -f /data/db.sqlite3-journal /data/db.sqlite3-wal /data/db.sqlite3-shm'

# 3. Restore uploaded files
docker compose run --rm --no-deps --user root -v "$(pwd)/backups/auto:/restore:ro" --entrypoint sh backend \
  -c 'mkdir -p /data/media && cp -a /restore/media/. /data/media/ && chown -R 10001 /data/media'

# 4. Start again (migrations run if the backup is older than the code)
docker compose up -d
```

On Windows Git Bash use `"$(pwd -W)/backups/auto:/restore:ro"` and prefix steps 2 and 3 with `MSYS_NO_PATHCONV=1`; in PowerShell use `"${PWD}/backups/auto:/restore:ro"`.

Rolling back to an older image: an older image does not know a newer schema. Restore a backup, or run `docker compose exec backend python manage.py migrate tracker <previous_migration>` before switching, then `docker compose up -d --build`.

Opportunities migration `0009` (search settings and exclusion rules): stop the scheduler before migrating (`docker compose stop scheduler`, then start it after the backend is up) so no scheduled run writes while the schema moves. To roll it back, run `docker compose exec backend python manage.py migrate opportunities 0008` with the NEW code before swapping the image, or restore the pre-migrate snapshot. Its new columns have database defaults, so an older image keeps working against the migrated schema. `docker compose exec backend python manage.py backfill_english_level` stores the detected English level on existing rows (optional, idempotent).

## Project layout

| Path | Contents |
| --- | --- |
| `docker-compose.yml` | The four services and the `crm-data` volume |
| `.env.example` | Documented overrides for Docker (copy to `.env`) |
| `backend/config/` | Django settings, URL routing |
| `backend/tracker/` | Companies, contacts, applications, events, attachments, prospects, catalogs, notifications, metrics; `backup_db`, `backup_media`, `reset_dev_db` commands |
| `backend/resume/` | Master profile and CV variants |
| `backend/assistant/` | LangGraph chat agent, tools, SSE endpoint |
| `backend/opportunities/` | Opportunities inbox, sources, scoring; `fetch_opportunities` command |
| `backend/content/` | Content module (projects, accounts, publications) |
| `backend/usage/` | Claude token usage and model prices |
| `backend/fixtures/` | `demo.json` (fictional sample data: companies, contacts, applications, events) |
| `backend/*.sh` | `docker-entrypoint.sh`, `scheduler-loop.sh`, `backup-loop.sh` |
| `frontend/src/modules/` | Feature modules: applications, catalogs, companies, content, opportunities, prospects, settings, usage |
| `frontend/src/{api,components,pages,shared,i18n}` | Older code, shared UI, translations (`i18n/locales/es.json`, `en.json`) |
| `docs/` | `features/opportunities.md`, `features/claude-usage.md`, `roadmap.md` |

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `port is already allocated` on 8080 | Set `FRONTEND_PORT` in `.env` (and add the new origin to `CSRF_TRUSTED_ORIGINS`), then `docker compose up -d`. |
| Admin login fails with a CSRF error | The URL in your browser is not in `CSRF_TRUSTED_ORIGINS`. |
| Chat bubble says "not configured" | `ANTHROPIC_API_KEY` is missing. Add it to `backend/.env` and `docker compose up -d --force-recreate backend scheduler`. |
| No LinkedIn results in the inbox | `APIFY_TOKEN` is empty, so both LinkedIn sources are skipped silently. Get on Board still works. |
| Scheduler says "Not due" | Expected: the daily search is off, already succeeded in this interval, or waits to retry. See `docker compose logs scheduler`. |
| Build fails with `UnknownIssuer` / `CERTIFICATE_VERIFY_FAILED` | An antivirus or proxy intercepts HTTPS. Add its root CA to the images instead of disabling verification; `extra-ca.crt` is already git-ignored. |
| Backend will not start after an update | A pre-migration snapshot may have failed (check `docker compose logs backend`, and that `./backups/auto` is writable). |

## Contributing and license

There is no contributing guide yet. Open an issue or pull request in the repository.

Released under the [MIT License](LICENSE).
