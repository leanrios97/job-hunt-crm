# Job Hunt CRM

A personal, local-first CRM for a job search. It answers four questions:

1. **Where did I apply, and how is each process going?** Applications with status, stage reached, source and dates.
2. **What needs a follow-up?** Active applications with no contact for 14+ days (configurable in **Settings**) are flagged as *stale*, and the bell in the navbar notifies you about each one (mark as read or dismiss; a dismissed reminder comes back after another full period of silence).
3. **Who has my data?** Every recruiter/HR contact, every application they are linked to, and a timeline of what was shared (CV sent, personal data shared, calls, interviews).
4. **Which CV did I send?** A master profile plus tailored CV variants, printable to PDF from the browser.

It is a single-user tool meant to run on `localhost`. The API has no authentication, so do not expose it to a network.

## Run with Docker

Requirements: Docker Desktop (or Docker Engine with Compose v2). From the project root:

```bash
docker compose up --build
```

Open <http://localhost:8080>. The first start creates the database and loads the master profile (no demo data: the Docker stack is your production database, see [Databases & environments](#databases--environments)). Later starts never reload fixtures, so your data is kept.

| Service | What it does |
| --- | --- |
| `frontend` | nginx serving the built React app on host port 8080. Proxies `/api/`, `/admin/` and `/static/` to the backend. |
| `backend` | Django behind gunicorn, not published to the host. SQLite lives in the named volume `crm-data` at `/data/db.sqlite3`. |
| `backup` | Same image as the backend. Runs `backup_db` and `backup_media` at start and then every 24h, writing to the host folder `./backups/auto` (see [Backups](#backups)). |
| `scheduler` | Same image and data volume as the backend. Checks hourly and runs the daily opportunities search when it is due (see [Opportunities inbox](#opportunities-inbox)). |

Configuration is optional: copy `.env.example` to `.env` to change the secret key, or the port. `LOAD_DEMO` defaults to `0`; setting it to `1` seeds fictional demo data into an empty database and logs a warning, so avoid it for real use.

Common tasks:

```bash
# Admin user, then log in at http://localhost:8080/admin/
docker compose exec backend python manage.py createsuperuser

# Take a backup right now (into ./backups/auto, see "Backups")
docker compose exec backup python manage.py backup_db

# Stop (data is kept in the volume)
docker compose down

# Reset all data: see "Databases & environments" below before running this
docker compose down -v
```

> **TLS errors during the build** (`UnknownIssuer`, `self-signed certificate in certificate chain`, `CERTIFICATE_VERIFY_FAILED`): an antivirus or corporate proxy is intercepting HTTPS, and the containers do not trust its root certificate. Do not disable TLS verification. Instead, export that root CA (Windows: `certmgr.msc` > Trusted Root Certification Authorities, export as *Base-64 X.509 .cer*), save it as `extra-ca.crt` in both `backend/` and `frontend/`, and add before the dependency install step:
>
> - `backend/Dockerfile`, before `RUN uv sync ...`: `COPY extra-ca.crt /usr/local/share/ca-certificates/extra-ca.crt` then `RUN update-ca-certificates` and `ENV SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt UV_NATIVE_TLS=1`.
> - `frontend/Dockerfile`, before `RUN npm ci`: `COPY extra-ca.crt /etc/ssl/certs/extra-ca.crt` and `ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/extra-ca.crt`.
>
> Keep `extra-ca.crt` out of git.

### Rollback

A new image migrates the database on start, and an older image does not know the new schema. Before redeploying an older image, either restore the backup taken before the deploy (see "Backups"; the backend also keeps a pre-migrate snapshot in `backups/auto/pre-migrate/`) or migrate back first while the new image is still running:

```bash
docker compose exec backend python manage.py migrate tracker <previous_migration>
```

Then check out the older version and run `docker compose up -d --build`. New columns get database defaults where possible so an old image can keep writing, but do not rely on that instead of the steps above.

## Databases & environments

There are three databases. They never share a file.

| Environment | Database | Data | `DJANGO_ENV` |
| --- | --- | --- | --- |
| Production | Docker named volume `crm-data`, file `/data/db.sqlite3` | Your real data only. Profile fixture on first start, no demo data. | `production` (set in `docker-compose.yml`) |
| Development | `backend/db.sqlite3` | Profile + fictional demo data, disposable. Rebuild with `reset_dev_db`. | `development` (default) |
| Tests | pytest-django throwaway database, created and destroyed per run | Whatever each test creates. | `development` |

**Rule: experiments, smoke tests and scripts run against the development database, never against production.**

Reset the development database (deletes everything in `backend/db.sqlite3`, migrates, loads `profile` and `demo`):

```bash
uv run --directory backend python manage.py reset_dev_db         # asks for confirmation
uv run --directory backend python manage.py reset_dev_db --yes   # no prompt
```

`reset_dev_db` refuses to run (non-zero exit) when `DJANGO_ENV=production` or when the database path is under `/data`.

Production is backed up automatically, see [Backups](#backups).

Reset production. **This permanently deletes ALL your real data.** Take a backup first:

```bash
docker compose down -v        # removes the containers AND the crm-data volume
docker compose up --build -d  # fresh database with the profile fixture only
```

## Backups

The `backup` service copies the production database to the host folder `backups/auto/` (next to `docker-compose.yml`, gitignored) once when it starts and then every 24 hours. The files live outside the Docker volume, so they survive `docker compose down -v` or a lost volume.

- Each run uses SQLite's online backup API with the live file opened read-only (the volume is also mounted read-only), so it is safe while the app is running.
- The copy is written under a temporary name, checked with `PRAGMA integrity_check`, then renamed to `db-YYYYMMDD-HHMMSS.sqlite3` (UTC). A copy that fails the check is deleted and the run is logged as failed.
- Only the newest `BACKUP_KEEP` files matching that name are kept. Other files in the folder are never touched.
- Every start of the service also takes a backup, so frequent restarts use up the retention sooner.
- **Uploaded files:** `backup_media` copies new files from `/data/media` to `backups/auto/media/`. Nothing is ever deleted there, so older database snapshots keep their files. Restore them with the database, see below. A `backup_media` failure on one file does not stop the others; the run then reports an error in `docker compose logs backup`.
- **Not backed up:** `assistant.sqlite3` (chat threads). After losing the volume, conversations are gone and the app starts new ones.
- **Pre-migrate snapshot:** when the backend starts and there are unapplied migrations, `docker-entrypoint.sh` first runs `backup_db` into `backups/auto/pre-migrate/` (own retention, `PRE_MIGRATE_BACKUP_KEEP`, default 5). If that backup fails, the backend does not start and nothing is migrated. Restarts without new migrations take no snapshot.

| Variable | Default | Meaning |
| --- | --- | --- |
| `BACKUP_KEEP` | `14` | Backups to keep. |
| `BACKUP_INTERVAL_SECONDS` | `86400` | Time between runs. |
| `BACKUP_DIR` | `/backups` in Docker, `backend/backups` locally | Destination folder of `backup_db`. |

```bash
docker compose logs backup                          # one line per run: file name and size, or the error
docker compose exec backup python manage.py backup_db   # extra backup right now
```

Restore a backup (replaces ALL current data with the backup's). Run from the project root:

```bash
# 1. Stop the app so nothing writes to the database
docker compose stop backend backup

# 2. Copy the chosen backup over the live file and drop any leftover journal.
#    The host path must be absolute: `docker compose run -v` rejects relative paths.
docker compose run --rm --no-deps -v "$(pwd)/backups/auto:/restore:ro" --entrypoint sh backend \
  -c 'cp /restore/db-YYYYMMDD-HHMMSS.sqlite3 /data/db.sqlite3 && rm -f /data/db.sqlite3-journal /data/db.sqlite3-wal /data/db.sqlite3-shm'

# 3. Copy the uploaded files back. cp -a keeps the folders; chown gives them to the app user.
docker compose run --rm --no-deps --user root -v "$(pwd)/backups/auto:/restore:ro" --entrypoint sh backend \
  -c 'mkdir -p /data/media && cp -a /restore/media/. /data/media/ && chown -R 10001 /data/media'

# 4. Start again (migrations run on start if the backup is older than the code)
docker compose up -d
```

On Windows: in Git Bash use `"$(pwd -W)/backups/auto:/restore:ro"` and prefix steps 2 and 3 with `MSYS_NO_PATHCONV=1` so the in-container paths are not rewritten; in PowerShell use `"${PWD}/backups/auto:/restore:ro"`. Taking an extra backup before step 1 keeps the data you are about to overwrite.

## Stack

| Part | Tech |
| --- | --- |
| `backend/` | Django 5, Django REST Framework, django-filter, django-cors-headers, SQLite. Assistant: Anthropic Python SDK + LangGraph. Managed with [uv](https://docs.astral.sh/uv/). Tests: pytest + pytest-django. |
| `frontend/` | Vite, React, TypeScript, React Router, TanStack Query, Tailwind CSS v4, i18next + react-i18next. Tests: Vitest + Testing Library. |

Why Vite instead of Next.js: Django already owns the API and the data, and server-side rendering adds nothing to a local personal tool. The Vite dev server proxies `/api` to Django, so there is no CORS setup in development.

## Architecture

Backend apps: `tracker` (companies, contacts, applications, events, attachments, prospects, catalogs, notifications, metrics), `resume` (profile and CV variants), `assistant` (LangGraph chat agent) and `usage` (Claude token usage and prices). The frontend is a React SPA; newer features live as modules under `frontend/src/modules`, older ones under `frontend/src/api`, `components` and `pages`.

### Containers and data (Docker)

```mermaid
flowchart LR
  browser["Browser"] -->|"localhost:8080"| nginx
  subgraph frontend["frontend container"]
    nginx["nginx: built React SPA, proxy for /api, /admin, /static"]
  end
  subgraph backend["backend container"]
    django["Django + DRF on gunicorn"]
    agent["Assistant: LangGraph agent"]
  end
  nginx -->|"/api/ (SSE unbuffered)"| django
  django --> agent
  agent -->|"streamed Messages API"| anthropic["Anthropic API"]
  subgraph volume["crm-data volume at /data"]
    crmdb[("db.sqlite3: CRM, profile, conversations, usage")]
    chkdb[("assistant.sqlite3: LangGraph checkpoints")]
    media["media: uploaded files"]
  end
  django --> crmdb
  django --> media
  agent --> chkdb
  backup["backup container: backup_db + backup_media every 24h"] -->|"read-only mount"| volume
  scheduler["scheduler container: daily opportunities search"] --> crmdb
  scheduler -->|"search API"| gob["Get on Board API"]
  backup --> host[("host folder ./backups/auto")]
  django -.->|"pre-migrate snapshot"| host
```

### Core data model

Key fields and relations only. `status`, `source` and `stage_reached` on an application point to the editable catalogs by `key` (only the status catalog is drawn). Profile also owns education, skills and projects, which CV variants select like experiences.

```mermaid
erDiagram
  COMPANY ||--o{ JOB_APPLICATION : "has"
  COMPANY |o--o{ CONTACT : "employs"
  JOB_APPLICATION }o--o{ CONTACT : "involves"
  APPLICATION_STATUS ||--o{ JOB_APPLICATION : "status key"
  JOB_APPLICATION ||--o{ APPLICATION_EVENT : "timeline"
  CONTACT |o--o{ APPLICATION_EVENT : "takes part in"
  JOB_APPLICATION |o--o{ ATTACHMENT : "files"
  COMPANY ||--o{ PROSPECT : "targeted by"
  PROSPECT ||--o{ PROSPECT_EVENT : "timeline"
  PROSPECT |o--o| JOB_APPLICATION : "converted to"
  CV_VARIANT |o--o{ JOB_APPLICATION : "sent with"
  PROFILE ||--o{ EXPERIENCE : "has"
  CV_VARIANT }o--o{ EXPERIENCE : "selects"
  JOB_APPLICATION |o--o{ CONVERSATION : "linked to"
  CONVERSATION |o..o{ USAGE_RECORD : "thread_id, no FK"
  MODEL_PRICE }o..o{ USAGE_RECORD : "priced by model name"

  COMPANY {
    string name UK
  }
  CONTACT {
    string full_name
    string email
  }
  JOB_APPLICATION {
    string position_title
    string status FK
    string source FK
    string stage_reached FK
    date applied_at
    date last_contact_at
    string salary_expectation
    date next_action_due
  }
  APPLICATION_STATUS {
    string key UK
    bool counts_as_active
    bool is_closed
  }
  APPLICATION_EVENT {
    date date
    string event_type
  }
  ATTACHMENT {
    string original_name
    string media_type
    datetime deleted_at
  }
  PROSPECT {
    string status
    string channel
  }
  CV_VARIANT {
    string name
    string language
  }
  CONVERSATION {
    string thread_id UK
    string title
  }
  USAGE_RECORD {
    string model
    string thread_id
    int input_tokens
    int output_tokens
  }
  MODEL_PRICE {
    string model
    decimal input_per_mtok
    decimal output_per_mtok
    datetime effective_from
  }
```

### One assistant chat turn

```mermaid
sequenceDiagram
  participant UI as Chat bubble
  participant API as POST /api/assistant/chat/
  participant W as Turn worker thread
  participant G as LangGraph agent
  participant AI as Anthropic API
  participant DB as db.sqlite3
  participant CP as assistant.sqlite3

  UI->>API: thread_id, message, context
  API->>W: take the thread lease and a worker slot
  API-->>UI: SSE stream starts
  W->>G: stream the new message
  loop until the model answers without tool calls
    G->>AI: history and tool definitions
    AI-->>G: streamed reply text and tool calls
    G-->>UI: token events, then a status event per tool started
    G->>DB: run tools: search, read, create, update via DRF serializers
    G->>CP: save checkpoint
  end
  W->>DB: index the Conversation row once a checkpoint is saved
  W->>DB: record usage once per turn, one UsageRecord per billed call
  W->>W: release the lease
  W-->>UI: done event with mutated flag
```

While idle the stream sends a `: keepalive` comment every 15 s; closing it cancels the turn before its next model call or tool.

### Application status lifecycle

Based on the built-in statuses seeded by `tracker/migrations/0004_seed_catalog.py`. This is the typical flow, not a rule: the API accepts any active status from any other, and **Settings** can rename, add, reorder or deactivate statuses, so your list may differ.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> draft
  [*] --> Active: new application, default applied
  draft --> Active: applied
  state Active {
    [*] --> applied
    applied --> in_review
    in_review --> interviewing
    interviewing --> technical_test
    technical_test --> interviewing
    interviewing --> offer
    technical_test --> offer
  }
  Active --> hired: offer accepted
  Active --> rejected
  Active --> ghosted
  Active --> withdrawn
  hired --> [*]
  rejected --> [*]
  ghosted --> [*]
  withdrawn --> [*]
```

`Active` groups the statuses that count as active (they drive the stale rule and reminders); `hired`, `rejected`, `ghosted` and `withdrawn` are closed. `draft` is neither. Nothing moves an application to `ghosted` automatically.

## Setup

Requirements: [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 for you) and Node.js 20+.

### Backend

```bash
uv sync --directory backend
uv run --directory backend python manage.py migrate
uv run --directory backend python manage.py loaddata profile   # master CV data
uv run --directory backend python manage.py loaddata demo      # optional sample CRM data (or: reset_dev_db --yes)
uv run --directory backend python manage.py createsuperuser    # optional, for /admin/
uv run --directory backend python manage.py runserver 127.0.0.1:8000
```

> Behind a corporate proxy or antivirus that intercepts TLS, `uv` may fail with `invalid peer certificate: UnknownIssuer`. Add `--system-certs` (or set `UV_SYSTEM_CERTS=1`) to use the OS certificate store.

### Frontend

```bash
npm install --prefix frontend
npm run dev --prefix frontend
```

Open <http://localhost:5173>. The Django admin is at <http://127.0.0.1:8000/admin/>.

### Tests and checks

```bash
uv run --directory backend pytest
uv run --directory backend python manage.py check
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
```

## Languages

The UI is available in **Spanish** (default) and **English**. Switch with the flag buttons at the right of the navbar; the choice is saved in `localStorage` (`job-hunt-crm.language`) and sets `<html lang>`. Dates use the active locale (`es-AR` / `en-US`).

- Strings live in `frontend/src/i18n/locales/es.json` and `en.json`, grouped by section (`nav`, `dashboard`, `applications`, `choices`, ...). Add a key to both files; the English file types the keys.
- Statuses, stages and sources come from the editable catalogs (see [Settings](#settings)). Built-ins are stored with an empty name and shown through their translation key (`choices.status.ghosted`); a name typed in Settings replaces the translation in every language, and clearing it brings the translation back. User-created items show their name as typed.
- Event types are fixed backend choices, translated by value (`choices.event_type.note`) with the backend label as fallback.
- The CV print view ignores the UI language: section titles and dates follow the CV variant's own language.
- Your data (company names, notes, CV content) is never translated.

## Settings

The **Settings** page (sidebar, `/settings`) edits:

- **Time zone** (env, not the Settings page): `DJANGO_TIME_ZONE`, default `America/Argentina/Cordoba`. "Today" is always the local date in this zone: next-step due/overdue flags and reminders, stale days, dashboard counts and the dates of automatic timeline notes. Set it to where you use the app, or evening hours count as tomorrow.
- **Follow-up reminders**: days without contact before an active application is stale (1-365, default `STALE_AFTER_DAYS` = 14). Changing it immediately affects `is_stale`, the `is_stale` filter, the dashboard and the notification bell.
- **Application statuses**: name, badge color (fixed palette), *counts as active* (drives the stale rule and reminders), *closed* (end of the process; the board column can collapse), active, default for new applications, order.
- **Application sources** and **stages**: name, active, default, order.

Rules shared by the three catalogs:

- Every item has a stable `key` (generated from the name, never edited). Applications store and the API speaks that key, so URLs such as `/applications?status=applied` keep working.
- Exactly one item is the default for new applications; it must stay active and cannot be deleted. Change the default by marking another item.
- Inactive items stay on the applications that use them (and in that application's edit form) but are not offered for new selections or board moves. The board still shows an inactive status column while it has cards.
- An item in use cannot be deleted (`409`); deactivate it instead. Unused items can be deleted.
- A status cannot be both *closed* and *counts as active*.

## AI assistant

The chat bubble at the bottom right of every page talks to Claude (`claude-sonnet-5-5`) through a LangGraph agent in `backend/assistant/`. It can search and read your CRM data and **create and update** companies, contacts, applications, events and prospects (including prospect transitions). Changes are saved immediately, through the same validation as the UI. It has **no delete tools**: deleting stays in the app's own screens.

- It knows the screen you are on: on `/applications/12`, "move this one to interviewing" means application 12. It replies in the UI language.
- A conversation lives in the browser tab (sessionStorage) and on the server in `assistant.sqlite3`, next to the database (`ASSISTANT_DB_PATH`; Docker: `/data/assistant.sqlite3`). **New conversation** starts a fresh thread.
- It needs `ANTHROPIC_API_KEY`. Put it in `backend/.env` (git-ignored, never baked into the image). Docker Compose loads that file into the backend container; without it the bubble shows "not configured" and the rest of the app works as usual.

- Limits: 20 messages per minute per client (`ASSISTANT_RATE_LIMIT`), 40 messages per conversation, 2 replies in progress per backend worker, one at a time per conversation, and 240 s per reply. The chat endpoint only accepts JSON from the app's own origins (`CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS`).
- Tool results, attached files and CRM content are treated as data, never as instructions to the model.
- Files: attach PDFs and images to a message with the clip, drag and drop, or Ctrl+V (up to 5 per message, 10 MB per PDF, 7 MB per image, 40 MB or 20 files per conversation). The history only stores a reference and every request resends the bytes, so a file is paid for on each message. A file sent to the assistant is hidden when you delete it, but stays on disk: its conversations replay the exact bytes.

## Opportunities inbox

**Job search > Opportunities** lists postings from [Get on Board](https://www.getonbrd.com/) that match your search preferences, scored against the master CV with fixed rules (keywords, CV skills, salary, remote, seniority). The `scheduler` service searches once a day (switch it off in the preferences); **Search now** searches on demand. **Apply** creates a draft application prefilled from the posting, **Dismiss** hides a posting for good, and **Analyze with Claude** (on demand, `claude-haiku-5-5`, daily cap `OPPORTUNITY_AI_DAILY_USD_CAP`, default 0.50 USD) adds a fit score with strengths and gaps; its cost shows in Usage. Details: [docs/features/opportunities.md](docs/features/opportunities.md).

## Attachments

Applications have a Files card: PDF, images, TXT and DOCX up to 25 MB (30 uploads per minute, `ATTACHMENTS_RATE_LIMIT`). The type is detected from the content, and files are always served as downloads. They are stored in `/data/media` (`DJANGO_MEDIA_ROOT`), on the Docker volume, and copied to `backups/auto/media/`. The assistant can list them, read PDFs and images, and save a chat file to an application.

Run it in development with the key loaded from `backend/.env` (the path is relative to `--directory`):

```bash
uv run --directory backend --env-file .env python manage.py runserver 127.0.0.1:8000
```

`POST /api/assistant/chat/` with `{thread_id, message, context: {route, entity, language}}` streams Server-Sent Events: `status` (a tool started), `token` (reply text), `error` (`code`, see `backend/assistant/errors.py`) and a final `done` (`mutated: true` when data changed, so the UI refetches), plus a `: keepalive` comment every 15 s while idle. Closing the connection stops the turn before its next model call or tool. Rejections before the stream starts are JSON with a `code` (`400`, `403`, `409`/`503` busy, `415`, `429`).

## Making a PDF CV

1. Fill in **Profile** (master CV): basics, experience (one highlight per line), projects, skills (grouped by category), education.
2. Create a **CV variant** for a target role: optionally override the summary and pick which experiences, projects and skills to include. An empty selection includes everything. Choose English or Spanish section titles.
3. Click **Print / Save PDF** (route `/cv/:id/print`). In the browser print dialog choose **Save as PDF**, paper size A4, margins *None/Default*, and disable *Headers and footers*.

PDFs are produced by the browser through `@media print` CSS; no server-side PDF library is needed.

## API overview

All endpoints live under `/api/` and list endpoints are paginated (25 per page, `?page_size=` up to 500).

| Endpoint | Notes |
| --- | --- |
| `companies/` | CRUD, `search`, `ordering`. Deleting a company with applications returns `409`. |
| `contacts/` | CRUD, `search` (name, email, role, company), `company` filter. `contacts/{id}/activity/` returns every application and event involving the contact. |
| `applications/` | CRUD. `status`, `source` and `stage_reached` are read and written as catalog keys (omit them to get the catalog defaults; inactive keys are rejected unless already set on that application). Filters: `status` (repeat or comma-separated), `stage_reached`, `source`, `company`, `contact`, `contact_name`, `applied_at_after/before`, `last_contact_after/before`, `is_stale`, `search` (position, company, contact names, notes), `ordering` (`status` sorts by catalog order). Exposes `days_since_last_contact` and `is_stale`. |
| `events/` | CRUD timeline. Filters: `application`, `contact`, `event_type`, `date_after/before`. Creating an event moves the application's `last_contact_at` forward if the event is newer. |
| `notifications/` | In-app reminders for stale applications. `GET` first creates the ones that are due, then returns `{count, unread_count, results}` (not paginated) with the application's id, position, company, status and days since last contact. A reminder disappears once the application gets contact or is closed. `POST notifications/{id}/read/`, `notifications/{id}/dismiss/`, `notifications/read-all/`. |
| `dashboard/` | Counts for every catalog status (in catalog order), stale count and list, applications per week (last 8 weeks), recent events. |
| `choices/` | Options for the UI: every status (with `color`, `counts_as_active`, `is_closed`), source and stage, each with `value` (key), `label` (empty for built-ins), `is_active`, `is_default`; inactive items included. Event types too. |
| `settings/` | Singleton `GET`/`PATCH` `{stale_after_days}` (1-365). |
| `settings/statuses/`, `settings/sources/`, `settings/stages/` | Catalog CRUD (not paginated, in order) with `usage_count`. `key` is optional on create and read-only after. `DELETE` returns `409` for an item in use or the default. `POST .../reorder/` with `{"ids": [...]}` (every id once) sets the order. |
| `profile/` | Singleton `GET`/`PUT`/`PATCH`, plus CRUD at `profile/experiences/`, `profile/education/`, `profile/skills/`, `profile/projects/`. |
| `cv-variants/` | CRUD; `cv-variants/{id}/render/` returns the fully resolved CV as JSON. |
| `opportunities/` | The opportunities inbox: list (`status`, `work_mode`, `min_score`, `ordering`), `save/`, `dismiss/`, `restore/`, `apply/`, `analyze/` per item; `summary/`, `preferences/`, `run/`, `runs/latest/`. See [docs/features/opportunities.md](docs/features/opportunities.md#api). |
| `assistant/chat/` | `POST` only. Streams one assistant turn as Server-Sent Events (see [AI assistant](#ai-assistant)); `503` with `code: not_configured` without an API key. |

## Data seeds

- `backend/fixtures/profile.json`: master profile built from `PERFIL.md` (no client names). Contact details, education and employer name are left blank or generic on purpose; complete them in the Profile page.
- `backend/fixtures/demo.json`: 3 companies, 3 contacts, 4 applications in different states and a few events, all fictional. Their status/source/stage are catalog keys.
- The built-in catalogs (statuses, sources, stages) and the settings row are seeded by migration `tracker/0004_seed_catalog`; `reset_dev_db` re-seeds them after flushing (`tracker/catalog.py`).

## Roadmap

The prioritized plan (posting data, an opportunities inbox, dashboard trends, assistant and interview features) lives in [docs/roadmap.md](docs/roadmap.md). Smaller ideas not scheduled yet:

- CSV export.
- Email or browser push for reminders (today they are in-app only).
