# Opportunities inbox

## Goal

Turn job discovery into review. You set your search preferences once; once a day (and on
**Search now**) the app pulls new postings from job boards, drops the ones that do not fit,
scores the rest against your master CV with fixed rules, and lists them in an inbox under
**Job search > Opportunities**. From there a posting is applied to (a prefilled draft
application), saved for later or dismissed for good. A Claude fit analysis is available per
posting, on demand only.

MVP source: [Get on Board](https://www.getonbrd.com/). Next: Tavily search (see the
[roadmap](../roadmap.md#2-opportunities-inbox-job-discovery-agent)).

## Data flow

```mermaid
flowchart LR
  scheduler["scheduler container: fetch_opportunities --if-due (hourly check)"] --> run
  button["Search now: POST /api/opportunities/run/"] --> run
  run["service.fetch_opportunities()"] -->|"one query per keyword, up to 3 pages"| gob["Get on Board API"]
  run --> normalize["normalize: HTML to text, salary, work mode, places, seniority"]
  normalize --> dedupe["skip known (source, external_id) and URLs already tracked as applications"]
  dedupe --> filters["preference filters"]
  filters --> score["rule score 0-100 + reason codes"]
  score --> db[("Opportunity rows, FetchRun row")]
  score -->|"score >= 70"| bell["new_opportunities notification"]
```

1. **Run.** `opportunities/service.py` opens a `FetchRun`, searches every keyword and closes
   the run with its counts or its error. The lock is the database itself: the
   `one_open_run_per_source` unique constraint (on `source`, where `finished_at` is null)
   allows one open run per source, so starting a run is inserting its open row and a second
   insert fails (`409`, `code: run_in_progress`). There is no check-then-insert window
   (SQLite has no `SELECT ... FOR UPDATE`). Before inserting, runs still open 10 minutes
   (`RUN_STALE_MINUTES`) after they started are closed as `stale`; the summary and
   `runs/latest/` do the same, so an abandoned run never shows as running forever.
2. **Normalize** (`opportunities/getonboard.py`). Description, functions, desirable,
   benefits and the company pitch become one plain-text description with line breaks
   (`opportunities/text.py`). Raw HTML is never stored or rendered.
3. **Deduplicate.** A posting found by several keywords is stored once. A posting already
   stored (any status, dismissed included) is skipped, so dismissed postings never return.
   A posting whose URL matches an application's `job_url` (see `comparable_url` under
   Inbox actions) is skipped too.
4. **Filter** and **score** (`opportunities/matching.py`, pure functions), then store. Each
   row is inserted in its own savepoint: a posting another writer stored first (the
   `unique_opportunity_per_source` constraint) is skipped, so `new_count`,
   `high_score_count` and the notification count only the rows this run inserted.
5. **Notify.** New postings with a rule score of at least 70 (`service.HIGH_SCORE`) add to
   one open "new opportunities" notification per day, linking to the inbox. Two runs racing
   to open it are settled by the `unique_open_opportunities_notification` constraint: the
   loser adds to the row the winner created (one `UPDATE`, no lost increment). The bell is
   best effort: a database error there is logged and the run keeps its stats and its `ok`.
   Any unexpected error after storing still records the counts known so far.

## Source: Get on Board

Public API, no authentication: `GET https://www.getonbrd.com/api/v0/search/jobs`.

| Fact | Detail |
| --- | --- |
| Request | `query=<keyword>&page=&per_page=50&expand=["company","tags","seniority","location_regions","location_tenants","location_cities"]`, plus `remote=true` when the only wanted work mode is remote. |
| Response | JSON:API `{data: [job], meta: {page, per_page, total_pages}}`. `expand` inlines company, tag, seniority and location names, so no lookup endpoints (and no lookup cache) are needed. |
| URL | `links.public_url` when it is a safe http(s) URL (see below); fallback `https://www.getonbrd.com/jobs/<id>`. |
| Salary | `min_salary` / `max_salary` have no unit in the API or its OpenAPI spec. The public job page marks them as **gross USD per month** (schema.org `currency=USD`, `unitText=MONTH`, "Gross salary ... USD/month"), so they are stored as `USD` / `monthly`. |
| Work mode | `remote_modality`: `fully_remote`, `remote_local`, `temporarily_remote` map to remote; `hybrid` to hybrid; `no_remote` to on-site. |
| Places | `remote_local` lists the countries (`location_tenants`) and regions (`location_regions`, e.g. `south_america`) a remote job is open to; office jobs list cities with their country. |
| Seniority | `locale_key`: `no_experience` and `junior` map to junior, `semi_senior`, `senior`; `expert` maps to lead (the closest CRM level above senior). |

Politeness: generic `User-Agent: job-hunt-crm` (no contact data), 10 s timeout per socket
operation, at most 3 pages per keyword, 5 MB per response, and a 90 s budget for the whole
run. The budget is a real deadline: the socket timeout never exceeds the time left, and the
body is read in 64 KB chunks that check both the deadline and the 5 MB cap, so a slow
trickle cannot keep a request alive past the run.

- **429**: the run stops at once (the remaining keywords are not requested), with
  `error_code: rate_limited` and `retry_at` = now + the `Retry-After` header (seconds or an
  HTTP date), but at least one hour.
- **5xx**: retried once after 2 s (`RETRY_BACKOFF_SECONDS`) when the deadline allows; a
  second failure records that keyword as `source_error` and the run moves on.

`links.public_url` is used only when it is an absolute `http://` or `https://` URL with a
host, no whitespace or control characters, and at most 500 characters (the field's length).
Anything else (`javascript:`, `data:`, relative or protocol-relative links) falls back to
`https://www.getonbrd.com/jobs/<id>` with the id URL-quoted.

## Preferences

`SearchPreferences` (singleton, `GET`/`PUT /api/opportunities/preferences/`):

| Field | Meaning |
| --- | --- |
| `keywords` | One search per keyword (up to 20, 60 characters each). |
| `work_modes` | Subset of `remote`, `hybrid`, `onsite`. Empty means any. |
| `countries` | Where you can work from: country slugs (`argentina`, ...) and `latam` (postings open to the whole region). Empty means anywhere. The options are in the response's `geography_options`. |
| `min_salary_usd` | Gross USD per month. Postings without a salary are kept. |
| `seniorities` | Subset of `junior`, `semi_senior`, `senior`, `lead`. Empty means any. |
| `enabled` | The daily run. **Search now** works either way. |

## Filters

Missing posting data never excludes a posting; the user decides.

- **Work mode**: the posting's mode must be wanted.
- **Seniority**: the posting's level must be wanted.
- **Salary**: the top of the range (max, else min), as gross USD per month, must reach
  `min_salary_usd`. A yearly USD salary is divided by 12 first. An **hourly** salary or a
  salary in **another currency** is treated as unknown and never excludes the posting (no
  safe hours-per-month figure, no exchange rates); it also never earns
  `salary_meets_minimum`. Get on Board itself always reports USD per month.
- **Place**: fully remote postings always pass. A remote posting limited to places passes
  when one of its countries is wanted, or one of its regions covers a wanted place (a South
  American country accepts `south_america` and `latam` regions; `latam` accepts any Latin
  American region). An office or hybrid posting must be in a wanted country.

## Scoring rules

Points per reason, capped at 100. Matching ignores case and accents and uses whole words
(`go` does not match `Google`; `node.js` and `c++` work).

| Reason code | Points | When |
| --- | --- | --- |
| `keyword_in_title` | 30 | A keyword is in the title. |
| `keyword_in_tags` | 15 | A keyword is a tag. |
| `keyword_in_description` | 5 | Only when no keyword is in the title or tags. |
| `cv_skills` | 6 per skill, max 36 | Skills of the master CV (Profile > Skills) found in the title, tags or description. |
| `salary_listed` | 10 | The posting shows a salary. |
| `salary_meets_minimum` | 5 | The salary reaches your minimum. |
| `remote` | 10 | A remote posting, and remote is a wanted mode. |
| `seniority_match` | 10 | The posting's level is a wanted one. |

Reasons are stored as `{code, params}` (for example `{"code": "cv_skills", "params":
{"skills": ["Python", "Django"], "count": 4}}`) and translated by the UI; the database holds
no user-facing text for them.

## Inbox actions

| Action | From | Result |
| --- | --- | --- |
| Save | new, dismissed | saved |
| Dismiss (optional reason, up to 300 characters) | new, saved | dismissed, never fetched again |
| Restore | saved, dismissed, or applied whose application was deleted | new |
| Apply | new, saved, dismissed, or applied whose application was deleted | applied: a **draft** application (applied date empty) with the company (matched by name, ignoring case, or created), title, URL, source **Get on Board** (a catalog item added by migration `opportunities/0002`, editable in Settings), salary range, work mode, location, seniority and description. `201`, `already_tracked: false`. |
| Apply, when an application already has the posting's URL | same | applied, linked to that (oldest) application; nothing is created. `200`, `already_tracked: true`. The UI toasts "It was already in your applications" and the notice above the list links to it. |

An invalid transition returns `409`. Deleting an application leaves its opportunity
`applied` with no application (the link is `SET_NULL`); the card then says so and offers
**Apply** and **Restore** again.

URLs are compared with `links.comparable_url`, both here and when a run skips postings
already tracked as applications: scheme and host lowercased, fragment and trailing slash
dropped, tracking parameters (`utm_*`, `ref`, `trk`, `gclid`, `fbclid`) removed. The rest
of the query is kept (sorted), because many boards identify the posting with it
(`?id=123`), and the path keeps its case.

## Claude analysis (on demand)

`POST /api/opportunities/{id}/analyze/` sends the posting and the master CV (headline,
location, summary, skills, the latest 8 experiences, projects) to
`OPPORTUNITY_AI_MODEL` (default `claude-haiku-5-5`, the cheapest model with a seeded price)
in one non-streaming request with a JSON schema output: `{score, summary, strengths, gaps}`,
written in Spanish. Effort is `low`. The posting is wrapped in `<posting>` tags and the
system prompt tells the model it is untrusted data. A description longer than 15,000
characters is cut, and the cut is marked in the prompt.

- **Cost tracking.** Usage is recorded through `usage.recording.record_calls` with thread id
  `opportunity:<id>`, so it appears in Usage; the top conversations table shows it as
  "Opportunity analysis #id" (the usage summary reports each thread's `origin`). The usage
  app never imports this one. The cost at the time is also stored on the opportunity
  (`ai_cost_usd`) for the note under the analysis.
- **Daily cap.** `OPPORTUNITY_AI_DAILY_USD_CAP` (default `0.50`): before the call, what the
  analyses since local midnight cost (`usage.spend.spent_usd("opportunity:", midnight)`)
  **plus the worst case of this call** must stay within the cap, else `409` with
  `code: daily_cap_reached`. The worst case is `MAX_TOKENS` (4000) of output plus the
  prompt estimated at one token per 2 characters (an overestimate), at the model's price in
  effect now (`analysis.worst_case_cost`). An unpriced model counts as 0, as in the reports.
  So the cap is never overshot.
- **One at a time.** Each analysis holds the `opportunity-analysis` lease (an
  `opportunities.Lease` row with a unique name, inserted atomically; SQLite has no row
  locks) from the cap check until its usage is recorded, so concurrent requests cannot both
  pass the check. A second request gets `409`, `code: analysis_in_progress`. The lease
  expires after 180 s (three times the 60 s request timeout) if its holder dies.
- **Errors.** No API key: `503`, `code: not_configured`. API failure, refusal, cut-off or
  unreadable answer: `502` with `code` `api_error`, `refused`, `truncated` or
  `invalid_response`. An answer that arrived is recorded in usage even when unusable.
- **Cost.** With Haiku 5.5 seed prices ($0.10 / $0.50 per MTok), an analysis of a few
  thousand tokens costs well under one cent.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/opportunities/?status=&work_mode=&min_score=&ordering=-score\|-published_at&page=` | The inbox, paginated |
| GET | `/api/opportunities/{id}/` | One opportunity |
| POST | `/api/opportunities/{id}/save/`, `restore/`, `dismiss/` (`{reason}`), `apply/` | Inbox actions |
| POST | `/api/opportunities/{id}/analyze/` | Claude analysis |
| GET | `/api/opportunities/summary/` | Counts per status, last run, `score_thresholds` (`{high: 70, medium: 40}`, `service.HIGH_SCORE` / `MEDIUM_SCORE`, which the score badge colors with; the UI falls back to the same values in `model/score.ts` until it loads), AI model, cap and today's spend |
| GET, PUT | `/api/opportunities/preferences/` | Search preferences |
| POST | `/api/opportunities/run/` | Search now (synchronous, returns the `FetchRun`; `409` while one runs) |
| GET | `/api/opportunities/runs/latest/` | `{run}`, null before the first run |

## Scheduler

The `scheduler` compose service uses the backend image with `scheduler-loop.sh`: every
`SCHEDULER_CHECK_SECONDS` (default 3600) it runs `python manage.py fetch_opportunities
--if-due`. The command (`service.is_due`) runs only when:

1. the daily search is on;
2. no **successful** run (manual or scheduled, `ok = true`) started in the last
   `OPPORTUNITY_FETCH_INTERVAL_HOURS` (default 24) minus one hour of slack; and
3. if the latest run did not succeed (failed, partial `time_budget`, `stale` or
   `rate_limited`), at least `RETRY_BACKOFF` (one hour) has passed since it started, and
   its `retry_at` (after a 429) has passed too.

So a failed run is retried on the next hourly check, never more than once an hour, and
restarts never cause extra runs. It mounts the `crm-data` volume
read-write and never migrates (the backend does, and the scheduler starts after the
backend is healthy). Logs: `docker compose logs scheduler`.

## UI

- **Inbox** (`/opportunities`): status tabs with counts (New, Saved, Dismissed, Applied),
  sort by match or publication date, cards with title, company, salary range (formatted
  like the application detail), work mode, place, seniority, "published 3 hours ago",
  applicants, score badge and reasons, tags, the description on demand and a link to the
  posting (new tab, `rel="noopener noreferrer"`). Every `href` built from stored data goes
  through `shared/lib/safeHref` (http and https only): the posting link here, the
  application's job URL and the company website. A value that is not http(s) is shown as
  plain text, never as a link. The header has **Search now** and the
  last run ("Last search: 3 hours ago · 12 new", or what failed).
- **Preferences** panel: keyword chips, work mode, places, minimum salary, seniority and the
  daily switch. It opens by itself while the inbox is empty.
- **Dashboard**: a "New opportunities" stat linking to the inbox.
- **Bell**: "Daily search: N new opportunities that fit your profile".

## Failure modes

| Failure | What happens |
| --- | --- |
| Get on Board returns 429 | The run stops at once and keeps what it read (`error_code: rate_limited`, `retry_at` from `Retry-After`, at least one hour away); the scheduler waits for it. |
| Get on Board returns 5xx | Retried once after 2 s; if it fails again, that keyword is recorded (`source_error`, e.g. `python: HTTP 503`) and the other keywords still run. |
| Get on Board times out, answers 4xx, or sends something that is not JSON or over 5 MB | That keyword is skipped and recorded (`source_error`); the other keywords still run and their postings are stored. |
| The 90 s budget runs out (also in the middle of a response) | The run stops and keeps what it read (`time_budget`); the scheduler retries an hour later. |
| No keywords | No request is made (`no_keywords`). |
| An unexpected bug | The run is closed with `unexpected` and the error; nothing is raised to the scheduler loop. |
| The process dies mid-run | The open run blocks new ones for 10 minutes, then is closed with `error_code: stale` by the next start or the next summary read. |
| An unreadable job in a page | That job is skipped and logged. |

## Limits

- One source (Get on Board). Its search is full-text, so results depend on how postings are
  tagged and worded.
- The rule score is a heuristic over keywords and CV skill names, not an understanding of
  the posting; the Claude analysis is the deeper (paid, on demand) check.
- The skill vocabulary is the CV's skill names only; synonyms ("JS" vs "JavaScript") do
  not match.
- A successful manual run resets the daily timer; a failed one does not.
- Dismiss reasons are stored but do not tune the filters yet.
