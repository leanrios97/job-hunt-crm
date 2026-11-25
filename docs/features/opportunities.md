# Opportunities inbox

## Goal

Turn job discovery into review. You set your search preferences once; once a day (and on
**Search now**) the app pulls new postings from job boards, drops the ones that do not fit,
scores the rest against your master CV with fixed rules, and lists them in an inbox under
**Job search > Opportunities**. From there a posting is applied to (a prefilled draft
application), saved for later or dismissed for good. A Claude fit analysis is available per
posting, on demand only.

Sources: [Get on Board](https://www.getonbrd.com/) and, optionally, LinkedIn through Apify (see
[Source: LinkedIn](#source-linkedin-apify)). Next: Tavily search (see the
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
   **Recency.** Right after normalizing, a posting whose `published_at` is older than
   `OPPORTUNITY_MAX_AGE_DAYS` (7 by default) is dropped: never stored, scored, counted in
   `fetched_count` (which counts distinct postings within the recency window) or notified. Exactly 7 days old is kept; a posting with no date is kept
   (its effective date is when it was fetched). It runs before deduplication, so it never
   touches rows already stored.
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

## Source: LinkedIn (Apify)

Optional and **off until `APIFY_TOKEN` is set**. It uses the Apify actor
`valig/linkedin-jobs-scraper` (API id `valig~linkedin-jobs-scraper`), which is paid per result
(about USD 0.0004 per job; the free plan includes USD 5 per month, roughly 12,000 jobs).
Code: `opportunities/apify_linkedin.py` (client + `normalize`), orchestration in `service.py`.

Settings. Every `APIFY_*` variable and the posts ones are read **once, when Django imports the settings**: after
changing one, restart both the `backend` and the `scheduler` containers.

| Variable | Default | Applies to | Meaning and cost rationale |
| --- | --- | --- | --- |
| `APIFY_TOKEN` | unset | both | Apify API token. Put it **only** in `backend/.env` (git-ignored; compose loads it into the `backend` and `scheduler` containers). Never in code, URLs, logs or run errors. Unset or blank: both sources are skipped with one INFO log line (not a failure). |
| `APIFY_RUN_TIMEOUT_SECONDS` | 150 | both, "Search now" | Total time budget of one source in a **"Search now"** request (jobs: all keywords; posts: the single run). When it ends, the run in flight is aborted. The request lowers it further (see below). |
| `APIFY_SCHEDULED_TIMEOUT_SECONDS` | 600 | jobs, scheduler | Total time budget of a **scheduled** jobs run (no proxy limit applies). |
| `APIFY_KEYWORD_TIMEOUT_SECONDS` | 120 | both, scheduler | Jobs: cap per keyword inside either budget, so one slow keyword cannot starve the others. Posts: the Apify wait of a scheduled run (one actor run serves every query). |
| `APIFY_FAILURE_BACKOFF_MINUTES` | 180 | both, scheduler | Wait before the scheduler retries a run that **returned nothing** (`fetched_count = 0`), even if it was billed. Waiting avoids paying again for a source that is down. |
| `APIFY_MANUAL_COOLDOWN_MINUTES` | 60 (minimum 1) | both, "Search now" | "Search now" skips a source (reason `cooldown`, one INFO log line) when its last run started less than this many minutes ago. Scheduled runs are not affected. Never 0: a double click would pay twice. |
| `APIFY_MAX_KEYWORDS_PER_RUN` | 5 | jobs | One actor run per keyword; only the first N keywords go to LinkedIn. Each keyword is a separate paid run. |
| `APIFY_LINKEDIN_LIMIT` | 50 | jobs | Jobs requested per keyword (clamped to 1..1000; results are truncated to it and it is also sent as Apify's `maxItems`). 5 keywords x 50 = 250 jobs = about USD 0.10 per run. |
| `APIFY_MAX_ITEMS_PER_MONTH` | 8000 | jobs | Item cap of the credit guard, read from `billed_items`. 8000 x USD 0.0004 = USD 3.2, under the shared budget. |
| `APIFY_POSTS_ENABLED` | 1 | posts | `0`, `false`, `no`, `off` or blank switches the posts source off (no Apify call, no analysis). Restart `backend` **and** `scheduler` to apply it. |
| `APIFY_POSTS_PER_QUERY` | 10 | posts | Posts requested per query (clamped to 1..50; sent as `maxPosts`). The actor's own default of 100 per query is expensive, so it is always sent. |
| `APIFY_POSTS_MAX_QUERIES` | 4 | posts | Queries per run. 4 queries x 10 posts = 40 posts = USD 0.08 per run, plus fees. |
| `APIFY_POSTS_MAX_ANALYSES_PER_RUN` | 40 | posts | Claude readings per run, shared by the fresh posts and the stored backlog; the rest stays `new` and is picked up by a later run. |
| `APIFY_POSTS_MAX_ITEMS_PER_MONTH` | 1500 | posts | Item cap of the credit guard for posts: 1500 x USD 0.002 = USD 3.00. |
| `APIFY_MONTHLY_BUDGET_USD` | 4.5 | both | USD budget shared by both Apify sources, from `billed_items` x price + one start fee per run. **4.5** because the free plan gives USD 5 per month and Apify bills on **its own billing period**, not the calendar month: the 0.5 of headroom absorbs the fees the estimate cannot see (empty queries) and a period that does not match. |
| `APIFY_PRICE_LINKEDIN_JOB_USD` | 0.0004 | jobs | Price per job of the `valig/linkedin-jobs-scraper` actor (pay per result). |
| `APIFY_PRICE_LINKEDIN_POST_USD` | 0.002 | posts | Price per post of the `harvestapi/linkedin-post-search` actor (pay per event): USD 0.002 per post. Fixed fees, in `service.py`: `POSTS_START_FEE_USD` 0.00005 per run, `POSTS_EMPTY_QUERY_FEE_USD` 0.001 per query that finds nothing, `JOBS_START_FEE_USD` 0.00005 per run. |
| `OPPORTUNITY_AI_DAILY_USD_CAP` | 0.50 | posts (and the analyze action) | Daily Claude spend cap. When it is already spent (or `ANTHROPIC_API_KEY` is missing) the posts source does **not** call Apify (reason `no_ai`): posts that cannot be read are not worth paying for. |

Flow per keyword: `POST /v2/acts/valig~linkedin-jobs-scraper/runs?maxItems=N` (JSON input,
`Authorization: Bearer <token>`), poll `GET /v2/actor-runs/{id}` every 5 s until `SUCCEEDED`
(`FAILED`, `ABORTED`, `TIMED-OUT` are errors; past the budget the run is aborted with
`POST /v2/actor-runs/{id}/abort`), then `GET /v2/datasets/{datasetId}/items?format=json&clean=true`.
**Resilience (both sources, `apify_linkedin.run_actor`).** The status poll and the dataset download are tried up to 3 times
when they fail for a passing reason (HTTP 5xx, 429, timeout, connection error), waiting about 0.5 s then 1 s (plus jitter), or
the `Retry-After` of a 429 if longer, and never past the run's deadline; any other 4xx is not retried, and the start call is
never retried (it could start a second paid run). Once Apify accepted a run, any error (Apify or unexpected) makes a best-effort
abort first, so a run nobody reads does not keep running (and billing). The dataset download is cut at 10 MB for jobs (5 MB for
posts) and when it passes the deadline plus one HTTP timeout.
Run and dataset ids from the API are URL-quoted and must be text or integers. Redirects are never
followed (any 3xx is an error), so the `Authorization` header can only go to `api.apify.com`.

Actor input: `keywords` (the keyword), `location` (only when the preferences name exactly one
country, e.g. `Argentina`; omitted for none, several or `latam`), `datePosted` from
`OPPORTUNITY_MAX_AGE_DAYS` (<= 1: `r86400`, <= 7: `r604800`, otherwise `r2592000`), `limit`, and
`skipJobId` (the stored LinkedIn ids, most recent first, at most 500, so known jobs are not
paid for again). **Remote filtering is not applied** to the search (the actor's remote switch
is unverified); the preferences' work-mode filter and the score handle it afterwards.

Mapping to the `Opportunity` fields (no model changes): `id` -> `external_id` (as text),
`url`, `title`, `companyName`, `location`, `description` (plain text; `descriptionHtml`
converted when missing), `postedDate` -> `published_at` (UTC; midnight for a date only; empty
when unreadable, which keeps the posting), `contractType` -> a tag, `workType` ->
`work_mode` (only Remote / Hybrid / On-site; otherwise unknown), `experienceLevel` ->
seniority (Entry level and Internship: junior; Associate: semi-senior; Director and
Executive: lead; Mid-Senior stays unknown), `salary` text -> range only when it names an explicit
currency (`USD`, `US$`, `EUR`, `€`; a bare `$` is ambiguous and ignored) **and** exactly one period, read from the
first number or range in the text (otherwise ignored), `applicationsCount` only when a plain number. An item
without id, URL or title, or that cannot be read, is skipped and counted in one WARNING log.
The recency rule, filters, score, dedup `(linkedin, external_id)` and the bell work as for
Get on Board.

**Failure isolation.** LinkedIn runs after Get on Board, with its own `FetchRun`
(`source: linkedin`). Any Apify error (HTTP 401/429/500, failed or timed-out run, bad body)
is recorded on that run (`source_error`, `rate_limited` with `retry_at`, `time_budget`) and
never changes the Get on Board run, which `POST /run/` still returns.

**Scheduling.** The scheduler (`fetch_opportunities --if-due`, `service.fetch_due`) judges each
source on its own: Get on Board by `is_due` (its own runs only), LinkedIn by its last run
(completed within the interval: skip; failed with nothing fetched less than
`APIFY_FAILURE_BACKOFF_MINUTES` ago or before `retry_at`: skip). **Partial success is success:** a
run that really returned at least one item (`fetched_count > 0`, never a charge) counts as completed even if a keyword
failed, so the next scheduled run waits the normal interval instead of re-running (and re-billing)
every keyword each hour. The failure is still recorded in `error`/`error_code`, and the UI shows
such a run as "partial".
A source that is not due, in progress, failed or backing off never holds the other back, and a
Get on Board retry never spends LinkedIn credits. Each source still has at most one open run.
"Search now" always runs Get on Board and runs LinkedIn unless the manual cooldown applies.

**`fetched_count` vs `billed_items`.** Two different numbers on every Apify `FetchRun` (Get on Board only has
`fetched_count`; its `billed_items` is always 0):

- `fetched_count` is what the source really returned (jobs: items the actor returned, summed over keywords, before the
  recency, duplicate, unreadable and filter steps drop any of them). It never includes a charge. It decides "partial
  success is success" in the due check, whether a posts run counts for the `24h` look-back, the "partial" or "failed" text of
  the UI and the management command's "fetched".
- `billed_items` is what Apify bills: the items returned on success; the requested maximum when a run that **started**
  failed, timed out, was aborted or raised (a run Apify never accepted is not charged); and, from the moment a run starts,
  that same maximum as a **provisional** value (written in the insert of the run's row). `_finish` replaces it with the real
  figure, and a run closed as `stale` keeps the provisional one, so a killed process still leaves its spend recorded. The
  credit guard (item caps, USD budget, shrink-to-fit) reads only this column. Migration `0008` backfilled it with the old
  `fetched_count` of the two Apify sources, which used to mix both meanings.

The `billed_items` of the runs started in the current calendar month are summed; at `APIFY_MAX_ITEMS_PER_MONTH` the source
is skipped with an INFO log, and below it the remaining budget shrinks each keyword's `limit`. Apify bills on its own billing
period, not necessarily the calendar month, so keep the cap a little under the plan's allowance.

**"Search now" time budget.** nginx closes the request after 300 s (`proxy_read_timeout`), so
the manual path has a hard budget of 270 s (`service.MANUAL_BUDGET_SECONDS`) for Get on Board
(up to about 90 s) plus LinkedIn. LinkedIn's deadline is
`min(APIFY_RUN_TIMEOUT_SECONDS, 270 - elapsed - 3 * 30 s)`; the reserve covers an HTTP call in
flight at the deadline, the abort and one more call (30 s each at worst). With less than 30 s
left LinkedIn is skipped with an INFO log instead of starting a run that would be aborted.
The scheduler has no proxy in front and uses `APIFY_SCHEDULED_TIMEOUT_SECONDS` as its total.

**Per-keyword cap and skipped keywords.** Each keyword's actor run gets at most
`APIFY_KEYWORD_TIMEOUT_SECONDS`. A keyword is never started with less than 30 s of budget left
(it would be aborted and billed), so it is not charged. Keywords not reached are listed in the
run's `error` ("Not reached: a, b") and are tried first on the next LinkedIn run (derived from the
last run's error text; no extra storage). Keywords that failed (not skipped) keep their order.

## Source: LinkedIn hiring posts (Apify)

Many interviews start from LinkedIn *posts* ("Estamos buscando...", "We're hiring...") rather than job ads. This
third source (`linkedin_post`, rows with `kind: post`) searches them with the actor `harvestapi~linkedin-post-search`
(no cookies), using the same `APIFY_TOKEN`. Stored source keys are `getonboard`, `linkedin` and `linkedin_post`
(the UI labels them "Get on Board", "LinkedIn Jobs", "LinkedIn Posts"); `linkedin` was not renamed.

- **Client.** The run lifecycle (start, poll, abort, Bearer header, redirect-refusing opener, safe errors) is the one of
  `apify_linkedin.run_actor(actor_id=...)`; `apify_posts.py` adds the input, the queries and `normalize`. One actor run
  serves all queries (a single start fee). The input always sends `maxPosts` (per query, `APIFY_POSTS_PER_QUERY`,
  clamped 1..50), `sortBy: date`, `scrapeReactions: false`, `scrapeComments: false` and `postedLimit` (`24h` for a
  scheduled run when a posts run that **returned posts** (`fetched_count > 0`) started within the last 48 h, or when
  `OPPORTUNITY_MAX_AGE_DAYS` is 1; otherwise the smallest limit covering the window: `week` up to 7 days, `month` up to 31, else
  `3months`). `maxItems` and `maxTotalChargeUsd` go as query parameters of the run start. Items
  beyond queries x maxPosts are dropped (and not counted).
- **Queries.** `SearchPreferences.post_queries` (up to 10, each at most 500 chars) when set; the run uses the first
  `APIFY_POSTS_MAX_QUERIES` valid ones. A query over 500 chars or with more than 5 `AND`/`OR`/`NOT` is never sent
  (counted in an INFO log). Otherwise defaults come from up to 3 usable keywords (3+ chars, no quotes, parentheses or
  operators; multi-word keywords are quoted), one template at a time: `"estamos buscando" kw`, `"buscamos" kw`,
  `"we're hiring" kw`, cut to the maximum. Defaults are used only when **nothing** was saved: if the user saved phrases and
  every one is invalid, or there are no saved phrases and no usable keyword, the source is skipped (reason `no_queries`)
  instead of searching something the user never chose.
- **Normalize.** `external_id = id`, `url = linkedinUrl` (http/https only), `published_at = postedAt.date` (UTC; falls back
  to `postedAt.timestamp` ms, else none), `description = content`, author name, headline (`info`) and profile URL
  with the query string stripped. The avatar is never stored. Provisional title: first non-empty line, 120 chars. Reposts
  (a `type` of repost/reshare, or a top-level key containing repost/reshare/originalPost/sharedPost with a non-empty,
  non-numeric value), and items without id, URL or content are skipped and counted. Posts older than the recency window are
  dropped before storing (but were billed).
- **Reading posts (Claude, `post_analysis.py`).** Reuses `analysis.py` (client, lease, daily USD cap, usage recorded under
  `opportunity:<id>`). Before any call a deterministic prefilter (ES/EN, accent-insensitive, at least 80 chars) dismisses noise
  (`dismiss_reason: no_hiring_signal`) for free. A strong announcement ("estamos contratando", "we are hiring", "join our
  team"...) passes; a weak word ("hiring", "seeking", "vacancy", "looking for talented...") passes only when the text is not a
  job seeker's ("open to work", "busco trabajo", "disponible para"...). The model gets no tools, a system prompt that says the post is
  untrusted, `<posting>` delimiters neutralized and the answer forced to a JSON schema (`is_hiring`, `role`, `company`,
  `seniority`, `work_mode`, `location`, `contact_channel`, `contact_value`, `summary`). Output is validated again: an email
  is kept only if it looks like an email and appears in the post (case-insensitively, stored as written); a link only if it
  is a safe http(s) URL of at most 300 chars that appears in the post as a whole (followed by whitespace, the end of the text or
  one trailing punctuation mark, never a prefix of a longer URL); `dm` only if the text invites a message and no other
  route exists; anything else becomes `unknown`. `is_hiring: false` stores the post as `dismissed` with
  `dismiss_reason: not_hiring` (dedup then never re-analyzes it). Otherwise title becomes `Role @ Company`, and company,
  seniority, work mode, location and contact are filled and the rule score is recomputed; the user's filters then run
  **again** on the enriched post, and one that now fails (say, on-site for a remote-only user) is dismissed with
  `dismiss_reason: filtered_after_analysis` (counted in `filtered_count`; which filters failed goes to `dismiss_filters`,
  see [Dismissal categories](#dismissal-categories)). Text written by the model (role, company, location,
  summary, title) has control, format (zero width, bidi) and surrogate characters removed and whitespace normalized. The summary
  goes to `ai_summary`; `Opportunity.extracted_at` marks the post as read (set even when the summary is empty; `ai_score` and
  `ai_analyzed_at` stay for the on-demand fit analysis).
  At most `APIFY_POSTS_MAX_ANALYSES_PER_RUN` posts are read per run, each call has a 20 s read timeout (5 s connect) and no
  retries, and no call starts with less than 40 s of the run's deadline left (the request's, or 8 minutes for the scheduler, well
  inside the 10 minutes after which a run is considered stale). Posts not read stay `new` with an unknown contact; the
  summary's `posts_pending_analysis` counts them and the UI says "N posts waiting for analysis". The inbox's analyze action
  reads them first (`post_analysis.enrich`).
- **No AI, no Apify; the backlog.** Before paying Apify the source checks that an `ANTHROPIC_API_KEY` exists and the daily AI cap
  is not spent; if not, it is skipped (`no_ai`). Each run reads, after the fresh posts and inside the same per-run cap and
  deadline, the stored posts that are visible, `new` and never read (`extracted_at` null), newest first. When Apify is skipped
  (not due, cooldown, a credit cap or no time) and the AI is available, that backlog is still read.
- **Run.** Own `FetchRun` (`linkedin_post`), own failure isolation, same due rules as jobs (partial success is completed,
  failure backoff `APIFY_FAILURE_BACKOFF_MINUTES`, manual cooldown). No token: skipped with one INFO log;
  `APIFY_POSTS_ENABLED=0` switches it off. `fetched_count` is what Apify returned and `billed_items` what it billed (see above);
  `new_count` counts only posts still `new` after reading (not dismissed as not hiring or by the filters).
- **Credit guard (USD).** `APIFY_MONTHLY_BUDGET_USD` (4.5) is shared by both Apify sources. Estimated month spend =
  jobs items x `APIFY_PRICE_LINKEDIN_JOB_USD` (0.0004) + post items x `APIFY_PRICE_LINKEDIN_POST_USD` (0.002), from the
  `billed_items` of this calendar month's runs (a failed started run is charged its full limit) plus one start fee per run. Before a run the
  items it may request shrink to what the budget and the source's item cap
  (`APIFY_MAX_ITEMS_PER_MONTH` jobs, `APIFY_POSTS_MAX_ITEMS_PER_MONTH` 1500 posts) allow: fewer posts per query first, then fewer
  queries; with none left the source is skipped with an INFO log. Apify bills on its own billing period, not the calendar month:
  keep the budget a little under the plan's allowance (free plan: USD 5 per month).
- **Cost math.** About USD 0.002 per post (USD 0.001 flat for a query that returns nothing, USD 0.00005 per start). The
  defaults (4 queries x 10 posts) cost at most USD 0.08 per run, so a daily run is about USD 2.4 per month; the 1500-post cap is USD 3.
  Claude readings use the cheapest model and the existing daily AI cap.
- **Unverified (confirm on the first live run).** The item shape is from a 2025 example: `id`, `linkedinUrl`, `content`,
  `author{name,info,linkedinUrl}`, `postedAt{date,timestamp}`; the repost field names (detection is defensive, so a
  reshare may slip through as a post); whether `maxTotalChargeUsd` is honored by this actor; whether `maxPosts` is per query or
  per run; the empty-query flat fee; the `postedLimit` values; that boolean syntax with quoted phrases is accepted.
- **Manual search budget.** "Search now" has 270 s in total, shared in order by Get on Board, jobs and posts; a source with
  under 30 s left is skipped (INFO log). Posts run last, so a jobs run that uses its whole budget can leave posts without time:
  select the sources you want (below).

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
| `max_english_level` | `any` (default, no filter), `none`, `A1`, `A2`, `B1`, `B2`, `C1`, `C2`: reject postings whose REQUIRED English level is strictly above it (`none` rejects any posting that requires English). Options in `english_level_options`. |
| `english_unspecified` | `allow` (default) or `reject`: what to do with a posting that requires English but states no level. |
| `blocked_phrases`, `blocked_companies` | Lists of strings (up to 50 each; a phrase has 3 to 80 characters, a company 2 to 80; trimmed, deduplicated ignoring case). The effective endpoint sends these limits as `rules_limits`. See "Exclusion rules". |
| `max_age_days`, `jobs_limit_per_keyword`, `max_keywords_per_run`, `posts_per_query`, `posts_max_queries` | Nullable runtime overrides of env defaults; see "Runtime overrides". |

## Exclusion rules

Unsuitable postings are rejected BEFORE they reach the inbox (`rules.evaluate(posting, prefs)` returns the first
reason that applies, in this order; the codes are also the `dismiss_reason`):

| Code | Rejects a posting when |
| --- | --- |
| `english_required` | the English level it REQUIRES is above `max_english_level` (with `english_unspecified` for "English, no level"). |
| `blocked_phrase` | any blocked phrase appears in the title or the description / post text, as a whole word or phrase (`java` does not match `JavaScript`, `go` does not match `Django`; case, accents and runs of whitespace ignored). A hyphen between letters counts as a space, so `full stack` matches `Full-Stack` (and `full-stack` matches `Full Stack`); `c++`, `c#` and `node.js` still match. A hyphen still separates words: `java` blocks `Java-based` and, knowingly, the rare spelling `java-script`, and `stack` blocks `Full-Stack`. |
| `blocked_company` | any blocked company is the posting's company, as whole words (`acme` blocks `ACME Corp`, not `Acmeology`). A post the model has not read yet has no company: only its author's NAME stands in, and only when the author is a LinkedIn company page (`/company/` in the author URL). A person's headline ("ex-Acme") never blocks; after extraction the extracted company is used. |

Every reason a row can be dismissed with automatically (the first three are the exclusion rules):

| `dismiss_reason` | Meaning |
| --- | --- |
| `english_required` | Requires more English than `max_english_level` accepts. |
| `blocked_phrase` | Contains a blocked phrase. |
| `blocked_company` | Comes from a blocked company. |
| `no_hiring_signal` | A LinkedIn post with no sign of hiring: dismissed by the prefilter, no model call. |
| `not_hiring` | The model read the post and it is not a hiring announcement. |
| `filtered_after_analysis` | After reading the post, its work mode or seniority fails the preference filters (a post hands the filters no countries and no salary). The failed filters are stored in `dismiss_filters`. |

How `english.exceeds(required, max_english_level, english_unspecified)` decides (`none` < `A1` < ... < `C2`):

| Detected level | max `none` | max `A2` | max `B2` | max `any` |
| --- | --- | --- | --- | --- |
| `none` (no requirement) | kept | kept | kept | kept |
| `unspecified` (English, no level) | rejected | `allow` kept, `reject` rejected | same as `A2` | kept |
| `A2` | rejected | kept | kept | kept |
| `B1` | rejected | rejected | kept | kept |
| `C1` | rejected | rejected | rejected | kept |

An empty level (not analyzed) is detected on the fly (`rules.ensure_english_level`, nothing is written) and never exceeds anything by itself.

Where they run:

- **Get on Board** and **LinkedIn jobs**: right after the preference filters. A rejected job IS stored, `dismissed` with
  the rule code (title, URL, company, a trimmed description, its `english_level` and its `rule_evidence`). It is hidden by
  default (the `dismissed` tab), restorable, deduplicated (the next run does not fetch or store it again) and it counts
  in `filtered_count` and `rejected_by_rule` but NOT in `new_count`; one INFO log line gives the count per reason (no
  content). Tradeoffs: for LinkedIn, Apify bills every item it returns, so a dropped job would be returned and billed
  again on every run, and a stored row also goes into the actor's skip list. Get on Board is free to fetch again, but it
  is stored too (it used to be dropped): the English detector is a heuristic, and a job it rejects wrongly is silently
  lost unless it can be seen and restored in one click. The price is one extra hidden row per rejected job.
- **LinkedIn posts**: before any Claude call, on the stored post (also the backlog), before the hiring-intent
  prefilter. A rejected post is stored `dismissed` with `dismiss_reason` = the code, its `english_level` set, is never
  sent to the model and is never counted as analyzed (it adds to `filtered_count`; the log says "N rejected by the
  rules"). After the extraction the rules run again with the extracted company and the stricter English level of the
  detector and the model, next to `filtered_after_analysis`, with the same codes. The model can only RAISE the level the
  detector found: when the detector saw an explicit negation or soft cue ("no excluyente", "se valora") and nothing
  else, the level stays `none` whatever the model says (`english.detect_detail` returns `(level, negated)`).
- **Evidence.** Every row a rule dismisses carries `Opportunity.rule_evidence` (at most 240 characters, exposed in the
  list and detail serializers and as `evidence` in every `/rules/preview/` sample): for `english_required` the ORIGINAL
  clause of the posting that states the English requirement (`english.explain`; empty when the level came from the model
  and no clause is known), for `blocked_phrase` the phrase as the user typed it, for `blocked_company` the company name
  as the posting shows it. Nothing else is stored. The card says "Dismissed by rule: English required (B2) - "<evidence>""
  and the evidence is rendered as plain text. Restoring a row (or the bulk undo) clears it.
- Only `new` rows are ever auto-dismissed: saved, applied and application-linked rows are never touched.
- **A restore sticks.** Restoring a row (the `restore` action, or the bulk undo) sets `Opportunity.rules_exempt`, and
  `rules.reject_reason` skips exempt rows in the pipeline, the backlog, the post analysis and the bulk apply.
- **A poison posting never aborts a run.** The rules run through `rules.screen`, which catches anything the detector or
  the rules raise for ONE posting, logs only the exception class (never the text), keeps the posting unevaluated
  (`english_level` empty) and reports `rule_errors=N` in the log line.
- Every run stores `FetchRun.rejected_by_rule` (`{english_required: 2, ...}`) for every source, exposed in `last_run`.

### English level detector (`english.py`)

`Opportunity.english_level` is the level a posting REQUIRES: `""` not analyzed, `none` no requirement found,
`unspecified` English required without a level, `A1`..`C2`. The ordering is `none < A1 < A2 < B1 < B2 < C1 < C2`
(`unspecified` is separate: it is rejected only with `english_unspecified=reject`, or when the maximum is `none`).
`english.detect` is deterministic (Spanish and English, accent and case insensitive). The design (the header of
`english.py` is the reference; the corpus is `tests/test_english_corpus.py`):

1. **Normalization.** Markdown emphasis (`**`, `_`, `~`), arrows (`➜`, `→`), `=`, `>` and typographic dashes are plain
   separators; `[B2]` is `(B2)`. `**Inglés:** B2`, `Inglés [B2]`, `Inglés ~ B2` and `INGLÉS B2` read the same.
2. **Blocks.** The text is cut at line breaks, `;`, `|`, bullets and a full stop plus space (never at commas, brackets or
   dashes) and grouped in paragraphs.
3. **Levels.** CEFR codes (`B2`, `B2+`, `nivel B2`) and words: basic/básico/elemental = A2; intermediate/intermedio/
   conversational/conversacional/medio = B1; upper intermediate/intermedio-alto = B2; advanced/avanzado/fluent/fluido/
   bilingual/native/nativo = C1 (plurals too). English mentioned as required with no level is `unspecified`; `bilingual`
   with no language named is `unspecified` only next to a requirement cue (`se requiere`, `buscamos`, `perfil`...).
4. **Ownership.** A level attaches to the nearest language only when nothing but filler (`de`, `nivel`, `in`, `required`...)
   sits between them. A level word that follows another skill is that skill's (`Excel avanzado y inglés básico` is `A2`;
   with `nivel` the word BEFORE it decides: `Excel nivel avanzado e inglés básico` is `A2`). A CEFR code after
   `licencia`/`categoría`/`carnet` is a licence (`Licencia C1 e inglés básico` is `A2`), and `medio` in `medio ambiente`,
   `medio tiempo`, `a medio plazo` is not a level.
5. **Coordinated levels take the LOWEST**: `básico o intermedio`, `básico/intermedio`, `básico y conversacional` are `A2`.
   Exception, kept because the earlier tests demand it: CEFR codes joined only by `/` or `-` (`B1/B2`, `B2-C1`) take the
   highest.
6. **Softness is block level.** A mention of English is not a requirement when a soft cue or a negation appears anywhere
   in its block, before or after it, with anything in between (`Advanced English would be a big plus`, `Inglés B2,
   deseable`, `Inglés avanzado es altamente valorado`), unless a STRONG cue (`excluyente` without `no`, `obligatorio`,
   `imprescindible`, `indispensable`, `mandatory`, `required`, `must`, `se requiere`, `es requisito`) is NEARER to the
   mention than the nearest soft cue (`Inglés B2 excluyente, Docker deseable` stays a requirement). A short block that
   follows (a parenthetical that begins with a cue, or at most four words made of cues and filler) softens the last
   English mention before it (`Inglés B2` + `(no excluyente)`, `; no excluyente`, `. No excluyente.`, line `Deseable`,
   `| no excluyente`); a header such as `Deseable:` or `Nice to have:` softens the rest of its paragraph until another
   header. The cue lexicon (desirable, plus, valued, ideal, preferred, nice-to-have family, negations) is grouped in
   `_SOFT_GROUPS`.
7. **Incidental or descriptive text is not a requirement**: `English Premier League`, `available in English`, `clases de
   inglés`, benefits and training the company offers (`Capacitación en inglés avanzado`, `Convenio con academias de inglés`,
   `Bono por inglés`, `inglés avanzado con profesor nativo sin costo`), and `Our customers are native English speakers`.
   English that is only read (`documentación en inglés`, `comprensión lectora en inglés intermedio`) is `A2` at most.
- Known limits: it is a heuristic, biased toward false accepts (a rejected job is lost, a wrong accept costs a click), and
  where two readings are possible the one that does not reject wins. False accepts: a requirement in the same block as a
  soft cue of something else (`Python deseable, inglés B2`), `No se aceptan CVs sin inglés avanzado` (a double negation
  read as `sin inglés`), `Professional working proficiency in English` and `daily meetings in English` (no level word:
  `unspecified`), `inglés y alemán intermedio` (the level goes to the nearest language). False rejects: a soft or
  negation wording the lexicon does not know, a level word glued to English across an unusual word. Blocks longer than
  1000 characters are cut, so a hostile 30000-character text costs linear time.
- **Where to add a phrase**: first add it to the matching list of `tests/test_english_corpus.py` (one list per pattern
  class: `soft_lexicon`, `trailing_cue`, `benefits`, `skill_ownership`, `markup`...), run it red, then extend the table the
  header of `english.py` names (`_SOFT_GROUPS`, `_STRONG`, `_INCIDENTAL`/`_BENEFIT_NOUNS`, `_LEVEL`, `_FILLER`,
  `_TYPOGRAPHY`, `_LICENCE`). Never edit a corpus label to make a test pass.
- The model's answer (`english_level` in the extraction schema, validated against the enum) is combined with the
  detector: the stricter wins.

### Runtime overrides

The five override fields are nullable (`null` = use the env default). One accessor (`tunables.effective`) serves every
consumer (recency window, the Apify jobs limit and keyword cap, posts per query and post queries): override clamped to
its range, else the env default.

| Field | Env default | Range |
| --- | --- | --- |
| `max_age_days` | `OPPORTUNITY_MAX_AGE_DAYS` (7) | 1..31 |
| `jobs_limit_per_keyword` | `APIFY_LINKEDIN_LIMIT` (50) | 1..100 |
| `max_keywords_per_run` | `APIFY_MAX_KEYWORDS_PER_RUN` (5) | 1..8 |
| `posts_per_query` | `APIFY_POSTS_PER_QUERY` (10) | 1..30 |
| `posts_max_queries` | `APIFY_POSTS_MAX_QUERIES` (4) | 1..6 |

The ceilings keep a typo from burning the month's credits: `PUT` of a larger value is a `400`, and a larger value stored
before (for example `posts_per_query=50`) is clamped to the ceiling when read. Example: 5 keywords at
`jobs_limit_per_keyword=100` and a job price of 0.0004 USD cost 5 x 100 x 0.0004 = 0.20 USD per run, about 6 USD a
month at one run a day, more than the default 4.5 USD budget: the effective endpoint shows
`estimated_cost_per_run_usd` and `estimated_cost_per_month_usd` per source (and `limits.apify.estimated_cost_per_month_usd`)
so that is visible before running. A run still open `OPPORTUNITY_RUN_STALE_MINUTES` (default 15) after it started is
closed as `stale`; the longest scheduled run with the largest ceilings (8 keywords within `APIFY_SCHEDULED_TIMEOUT_SECONDS`
= 600 s) stays below that (`tests/test_stale_window.py`).

The env default itself is returned as set (the clients keep their own clamps, so an operator's explicit env value
never changes behavior). The monthly USD budget, the item caps, the price constants, the AI daily cap, the timeouts and
the kill switches stay env-only: they are shown read-only by the effective endpoint and can never be written through
the API.

### Migration 0009

Additive: the new `SearchPreferences` fields, `Opportunity.english_level`, `Opportunity.rules_exempt` and
`Opportunity.rule_evidence` (`CharField(240)`, `db_default=""`), and `FetchRun.rejected_by_rule`. Every new NOT NULL column has a database default (`db_default`, Django 5+), so an image from
before the migration keeps inserting rows after the schema moved. The migration imports no application code. One data
step (a no-op when reversed): if a `SearchPreferences` row already exists its `max_english_level` is set to **`A2`** (an
explicit user decision: the maximum accepted English level; nothing is created on a fresh install, which keeps `any`).
Nothing is dismissed by the migration: use preview/apply.

`Opportunity.english_level` is NOT backfilled by the migration (a slow detector inside a schema migration would hold the
database). Rows keep `""` and the rules detect the level on the fly; store it with the idempotent command
`python manage.py backfill_english_level` (batches of 500, only rows with an empty level, prints the counts).

**Deploy.** Stop the `scheduler` container before the backend migrates, start it after (a scheduled run must not write
while the schema moves): `docker compose stop scheduler`, rebuild and start the backend, then `docker compose start scheduler`.

**Rollback.** Run `docker compose exec backend python manage.py migrate opportunities 0008` with the NEW code BEFORE
swapping the image (the old image cannot unapply a migration it does not know), or restore the pre-migrate snapshot in
`backups/auto/pre-migrate/`. Thanks to the database defaults an old image also runs against the migrated schema.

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

## Dismissal categories

Every dismissed row has a `dismiss_category` (closed list) next to `dismiss_reason` (the automatic code or the user's
note), `dismiss_filters` (the preference filters that failed, if a filter dismissed it) and `dismissed_at`. All four are
cleared when the row leaves `dismissed` (restore, save, apply, rules undo); a user dismissal stores no failed filters.

| Category | Set by |
| --- | --- |
| `english` | `english_required` (rules, pipeline, post reading) |
| `work_mode`, `seniority`, `location`, `salary` | `filtered_after_analysis`: the failed filter with the highest priority (below); also the user |
| `low_match` | `filtered_after_analysis` with no specific failed filter known (rows the backfill could not explain) |
| `not_hiring` | `not_hiring`, `no_hiring_signal` |
| `other` | `blocked_phrase`, `blocked_company` (no finer category can be told from the code) |
| `stack`, `removed` | Only the user (the dismiss dialog) |

The map lives in `dismissals.py` (`CATEGORY_OF_REASON`); a row is counted as automatic when its reason is one of those
codes. There is no `duplicate` category: duplicates are skipped at fetch time, never stored dismissed. Migration
`0010_dismiss_category` backfilled the existing rows (codes exactly, free text by keyword, e.g. `ingl` → english,
`mexico`/`ubicaci`/`pais`/`residente`/country names → location, `retir`/`elimin`/`no se ha encontrado` → removed, else `other`; `dismissed_at`
from `updated_at`).

### Failed filters (`dismiss_filters`)

`matching.filter_failures(posting, prefs)` returns every preference filter a posting fails, in priority order, as
`{"filter", "expected", "found"}` (`passes_filters` is "no failures"). Missing posting data never fails a filter.

| Priority | `filter` | Fails when | `expected` | `found` |
| --- | --- | --- | --- | --- |
| 1 | `location` | The place check fails (see [Filters](#filters)) | the wanted places | the posting's country/region slugs, comma-separated (or its remote modality) |
| 2 | `work_mode` | The work mode is known and not a wanted one | the wanted modes | the posting's mode |
| 3 | `seniority` | The seniority is known and not a wanted one | the wanted levels | the posting's level |
| 4 | `salary` | The monthly USD top is below the minimum | `[min_salary_usd]` | the monthly top, whole dollars |

Only the post reading (`post_analysis._apply`) stores filtered rows: a job that fails the filters at fetch time is
never stored. A post hands the filters no countries and no salary, so in practice only `work_mode` and `seniority`
fail there. The category is the first failure by priority (`dismissals.primary_category`); `dismiss_reason` stays
`filtered_after_analysis`. There is no score threshold that dismisses anything, so `low_match` only remains on rows
whose failure cannot be told. `reasons` is NOT reused: it explains the score.

Migration `0011_dismiss_filters` backfilled the `low_match` rows without failures: it re-derives the work mode and
seniority failures from the row's stored `work_mode`/`seniority` against the CURRENT preferences (no model call). A row
whose values are unknown or now accepted, or every row when no preferences are saved, stays `low_match`. Idempotent;
`dismiss_reason` and `updated_at` are kept; going back puts those rows back to `low_match`.

The card and the grid row of a dismissed posting say which filters failed and with what: "No cumple: modalidad
(presencial), seniority (junior)".

The **Descartes** tab (`/opportunities/dismissals`) charts them (by category, by category and source, per week, and
**Filtros que fallaron**: `by_filter` counts per failed filter, a row counting once in each of its filters, with
`filtered_total` rows having at least one; hidden when none failed) with
KPI tiles, date and source filters kept in the URL, and per-category keywords: TF-IDF (scikit-learn) over title and
description, unigrams and bigrams, lowercase without accents, URLs, emails or numbers, English and Spanish stopwords
(`stopwords_es.txt`), `min_df=2`; a term's score is its mean weight inside the category minus outside it. A category
with fewer than 5 postings gets no keywords. Computed on request (`keywords.py`), cached 10 minutes under a key that
changes with the filters, with any dismissal and with any change of category (a digest of each row's category, since a
data migration recategorizes rows without touching `updated_at`).

## Inbox actions

| Action | From | Result |
| --- | --- | --- |
| Save | new, dismissed | saved |
| Dismiss (required `category`, optional note up to 300 characters) | new, saved | dismissed, never fetched again |
| Restore | saved, dismissed, or applied whose application was deleted | new |
| Apply | new, saved, dismissed, or applied whose application was deleted | applied: a **draft** application (applied date empty) with the company (matched by name, ignoring case, or created), title, URL, source **Get on Board** (or **LinkedIn** for a LinkedIn posting) (a catalog item added by migration `opportunities/0002`, editable in Settings), salary range, work mode, location, seniority and description. `201`, `already_tracked: false`. |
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
| GET | `/api/opportunities/?status=&kind=job\|post&source=a,b&work_mode=&min_score=&ordering=-score\|-published_at&page=` | The inbox, paginated. Hides rows older than 7 days (see below). `kind` and `source` (one or several comma-separated keys of `getonboard`, `linkedin`, `linkedin_post`) answer `400` when unknown. Every row has `source`, `kind`, `author_name`, `author_headline`, `author_url`, `contact_channel` (`email`/`dm`/`link`/`form`/`unknown`) and `contact_value` |
| GET | `/api/opportunities/{id}/` | One opportunity |
| POST | `/api/opportunities/{id}/save/`, `restore/`, `dismiss/` (`{category, note?}`, `category` required, one of the dismissal categories, else `400`), `apply/` | Inbox actions |
| GET | `/api/opportunities/dismissals/insights/?from=YYYY-MM-DD&to=YYYY-MM-DD&source=a,b` | The dismissals dashboard (see Dismissal categories). Dates are inclusive local days over `dismissed_at`; a bad date, `from > to` or an unknown source is a `400`. Returns `{range, timezone, total, auto, manual, by_category: [{category, count, share}] (count desc), by_category_source: [{category, source, count}], weekly: [{week_start (Monday, local), total, by_category}] (gaps filled with zeros), top_category, by_filter: [{filter, count, share}] (count desc, then priority; a row counts in each of its filters), filtered_total, min_keyword_docs, keywords: [{category, docs, enough_data, terms: [{term, score, docs}]}]}` |
| POST | `/api/opportunities/{id}/analyze/` | Claude analysis |
| GET | `/api/opportunities/summary/` | Counts per status (`counts`; honors the same `?source=` filter as the list), `by_kind` (`{job: {new,saved,dismissed,applied}, post: {...}}`, same visible rows and source filter, so each kind agrees with the list filtered by `kind`), `by_source` (`{getonboard, linkedin, linkedin_post}` visible rows, zeros included, not narrowed by `source`), `latest_linkedin_post_run` (same shape as the other runs) and its sibling `posts_pending_analysis` (visible `new` posts the model has not read yet, not narrowed by `source`), last run (`latest_run`, Get on Board; `latest_linkedin_run`, null until LinkedIn ran), `score_thresholds` (`{high: 70, medium: 40}`, `service.HIGH_SCORE` / `MEDIUM_SCORE`, which the score badge colors with; the UI falls back to the same values in `model/score.ts` until it loads), AI model, cap and today's spend |
| GET, PUT | `/api/opportunities/preferences/` | Search preferences, including `post_queries` (list of strings, each at most 500 chars, at most 10, trimmed and deduplicated) |
| GET | `/api/opportunities/preferences/effective/` | Read-only effective configuration: `search` (keywords, `post_queries` `{saved, effective, derived, skipped_invalid}`, `linkedin_keywords`, work modes, countries, seniorities, min salary), `rules` (the four rule fields plus `rule_dismissed_count`: visible rows the rules dismissed), `rules_limits` (`blocked_max_entries`, `blocked_min_phrase_chars`, `blocked_min_company_chars`, `blocked_max_chars`, `post_queries_max`, `post_query_max_chars`), `tunables` (per name `{value, source: custom\|default, default, min, max}`), `sources` (per source `{enabled, last_run, due, next_due_at, scheduled, estimated_cost_per_run_usd, estimated_cost_per_month_usd}`), `limits` (read-only: Apify budget, month spend, estimated monthly cost, item caps and use, AI daily cap and today's spend, fetch interval, manual cooldown, timeouts) and `credentials` (`apify_token_configured`, `anthropic_key_configured`: booleans, never a secret). Each block is assembled on its own: one that fails is `{"error": "unavailable"}` and the others still answer. Reads never create the preferences row |
| POST | `/api/opportunities/rules/preview/` | Body: candidate `max_english_level`, `english_unspecified`, `blocked_phrases`, `blocked_companies` (unsaved; an omitted field uses the saved value; invalid is a `400`). Returns `{affected, by_rule, by_source, by_kind, samples (up to 20 of {id, title, source, kind, rule}), scanned, truncated}` over the visible `new`, unlinked rows (at most 5000 read). Read-only: no writes, no model, no network |
| POST | `/api/opportunities/rules/apply/` | Same body plus a required `confirm_count`: the `affected` number of the preview (missing or invalid is a `400`). The rules are evaluated outside any transaction; if the real count differs the answer is `409 {code: "preview_changed", affected: N}` and nothing changes; otherwise only chunked `UPDATE`s run in one short transaction (`status=dismissed`, `dismiss_reason` = the rule code), and a locked database is `409 {code: "busy"}`. Idempotent; restorable with `restore`; never touches saved, applied, linked, hidden or restored (`rules_exempt`) rows. Returns `{dismissed, by_rule, by_source, by_kind, scanned, truncated}`. It does NOT save the preferences. |
| POST | `/api/opportunities/rules/undo/` | Restores every visible row dismissed with a rule code (`status=new`, empty `dismiss_reason`, `rules_exempt=true`), chunked. Returns `{restored, by_rule}`. `409 busy` like apply |
| POST | `/api/opportunities/run/` | Search now (synchronous; `409` while Get on Board runs). Optional JSON object `{sources: [...]}`, a non-empty list of unique keys; omitted means all three, an invalid one is a `400` under `sources`, and a body that is not a JSON object (a list, a string, a number) is a `400` under `body`. Returns the Get on Board run (the latest stored one when it was not selected) plus `sources`: per selected source `{source, status: ran\|skipped\|failed\|partial, reason: null\|no_token\|cooldown\|budget\|time\|in_progress\|error\|no_ai\|no_queries, fetched_count, new_count}` (and `retry_after_seconds` for a cooldown). `no_ai` (posts): no Anthropic key or the daily AI cap is spent, so Apify was not paid; `no_queries` (posts): no valid search phrases. `skipped` with a null reason means there was nothing to search (switched off, no keywords, or a source that was not due). A source that returned nothing before failing is `failed`, one that returned something is `partial`. The 270 s ceiling is shared by the selected sources only; the per-source cooldown and the credit guards still apply |
| GET | `/api/opportunities/runs/latest/` | `{run}`, null before the first run |

Every opportunity row also carries `english_level` (see the detector) and `rule_evidence` (read-only, see Evidence). The new dismiss reasons `english_required`,
`blocked_phrase` and `blocked_company` flow through the existing list, detail and `restore` endpoints unchanged. Like the
rest of this API, none of these endpoints is authenticated (a pre-existing, project-wide decision); preview, apply and
the effective configuration are cheap and bounded (no network, no model; the rows are read in chunks of 500, only the
fields the rules need, with the description cut to the detector's 30000 characters). Preview, apply and undo share one
DRF throttle scope, `rules` (`RULES_RATE_LIMIT`, default `20/min`), and the preference writes (`PUT`/`PATCH`) another,
`preferences_write` (`PREFERENCES_WRITE_RATE_LIMIT`, default `30/min`), per client like the assistant and attachments.

### Recency rule (list and summary)

Rows are hidden, never deleted, once their effective date, `Coalesce(published_at,
fetched_at)`, is older than the recency window (`max_age_days` override, else `OPPORTUNITY_MAX_AGE_DAYS`, 7) days; exactly 7 days old is still
visible. It applies to every status, `saved` and `dismissed` included. Rows with status
`applied` or with an application linked are always visible. `Opportunity.objects.visible()`
(`opportunities/models.py`) implements it, and both the list and the `summary` counts use
it, so tab counts, the dashboard card and the list agree. Detail and the action endpoints
still work for a hidden row's id. Hidden rows still deduplicate later fetches, so they
never come back.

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
- A dismissed card with a rule reason shows "Dismissed by rule: English required (B2) - "<evidence>"" (the evidence is
  plain text) next to Restore, and the rules preview lists the evidence of each sample row, so a wrong rejection can be
  verified and undone in one click.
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

## Rollback

The posts source and its schema changes are additive, so the safe order matters:

1. **Switch the source off first.** Set `APIFY_POSTS_ENABLED=0` in `backend/.env` and restart **both** the `backend` and the
   `scheduler` containers (the setting is read when Django imports the settings, so a running container ignores the change).
   Nothing calls Apify or Claude for posts after that; the stored posts stay in the inbox.
2. **Before downgrading the code**, delete the rows with `source = 'linkedin_post'` (`Opportunity` and `FetchRun`): an older
   image does not know that source key (or the `kind`, author and contact columns) and would fail validating or listing them.
3. **The database.** A new image migrates on start; an older image does not know the new schema. The backend takes a
   pre-migrate snapshot in `backups/auto/pre-migrate/` before applying migrations (see the README): restoring it is the
   rollback path for the schema. Migration `0009` (search rules) is covered in "Migration 0009" above: stop the `scheduler`
   container before migrating, and roll back with `migrate opportunities 0008` using the new code before swapping the
   image, or restore the snapshot. Migration `0008` is additive (`FetchRun.billed_items`, `Opportunity.extracted_at`); its data
   steps are no-ops when reversed.

## Limits

- Three sources (Get on Board, and LinkedIn jobs and posts when `APIFY_TOKEN` is set). Applying a post creates the usual draft with source `linkedin`, the post text as job description and notes made of the post URL, author and headline, contact channel and value, and the first 1500 chars of the post. Get on Board's search is full-text, so results depend on how postings are
  tagged and worded.
- The rule score is a heuristic over keywords and CV skill names, not an understanding of
  the posting; the Claude analysis is the deeper (paid, on demand) check.
- The skill vocabulary is the CV's skill names only; synonyms ("JS" vs "JavaScript") do
  not match.
- A successful manual run resets the daily timer; a failed one does not.
- Dismiss reasons are stored but do not tune the filters yet.
