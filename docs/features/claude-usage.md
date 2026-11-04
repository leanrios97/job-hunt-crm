# Claude usage and cost

## Goal

Show how much the AI assistant spends on the Anthropic API: tokens and USD cost per
period, per model, per day and per conversation, priced with a versioned price table
the user can refresh from Anthropic's pricing page or edit by hand.

## Data model (backend app `usage`)

The assistant only *reports* what each API call used; the `usage` app owns storage,
prices and reports. Keeping it out of `assistant` means the chat code never knows about
prices, and the reports can grow (other callers, budgets) without touching the chat.

**UsageRecord** - one row per billed model attempt:

| Field | Meaning |
| --- | --- |
| `created_at` | When the response was received |
| `model` | Model that ran the attempt (e.g. `claude-sonnet-5-5`) |
| `kind` | Attempt kind from the API: `message`, `fallback_message`, `compaction`, `advisor_message` |
| `input_tokens` | Uncached input tokens |
| `output_tokens` | Output tokens (thinking included) |
| `cache_creation_5m_input_tokens` / `cache_creation_1h_input_tokens` | Cache writes by TTL |
| `cache_read_input_tokens` | Cache hits and refreshes |
| `thread_id`, `conversation` | The assistant thread; the FK is `SET_NULL`, so deleting a conversation keeps its cost |

**ModelPrice** - one *version* of a model's prices, in USD per million tokens:
`input`, `output`, `cache_write_5m`, `cache_write_1h`, `cache_read`, plus `effective_from`,
`source` (`seed`, `manual`, `web`), `source_url` and `created_at`.

## Where usage is captured

`assistant/llm.py` is the single place a response arrives (`stream.get_final_message()`
on the streamed call). It turns `usage` into one entry per attempt:

- With `usage.iterations` (server-side fallback, compaction, advisor), one entry per
  iteration, priced at the model that ran it. Top-level `usage` only covers the attempt
  that produced the message, so it is not enough on its own.
- Otherwise one entry from the top-level `usage` and `message.model`.
- `usage.cache_creation.ephemeral_5m/1h_input_tokens` split the cache writes; when the
  split is missing the whole `cache_creation_input_tokens` counts as 5-minute writes.

The graph forwards the entries in its `usage` event and `ChatService` hands them to
`usage.recording.record_calls` on the turn's worker thread, after the step's text has
streamed. Recording never fails a turn: errors are logged and the turn goes on.

## How cost is computed

```
cost = ( input_tokens                   * input
       + output_tokens                  * output
       + cache_creation_5m_input_tokens * cache_write_5m
       + cache_creation_1h_input_tokens * cache_write_1h
       + cache_read_input_tokens        * cache_read ) / 1_000_000
```

Costs are computed when a report is asked for, never stored, so a corrected price
re-prices the past it covers.

## Price versioning rules

- A price row is never edited. A change is a new row.
- The price of a record is the row for its model with the greatest
  `effective_from <= record.created_at`.
- A model matches a row with the same id, else the longest row id it starts with
  (so `claude-haiku-4-5-20251001` uses `claude-haiku-4-5`).
- Records with no matching row cost 0 and are listed as "unpriced" in the report.
- `(model, effective_from)` is unique.
- Seed: the prices on Anthropic's pricing page on 2026-11-03, `effective_from`
  2026-01-01 (before any record can exist), `source = seed`.

## "Update prices" flow

`POST /api/usage/prices/refresh/`

1. Fetch `https://platform.claude.com/docs/en/about-claude/pricing.md` (the Markdown
   version of the official pricing page) with a 10-second timeout.
2. Parse the "Model pricing" table (`usage/pricing_page.py`, unit-tested on a saved
   copy). Retired models and Haiku 5.5's "over 100,000 tokens" tier are skipped.
3. For each model, compare with its current row. Same prices: `unchanged`. Different or
   new model: a new `web` row.
4. `effective_from` of a new row: a past date the page gives for that row in a footnote
   ("effective", "starting", "as of", "beginning" + "Month D, YYYY"), if it is later than the
   current row; otherwise now. Prices "start counting" from that moment.
5. Response: `{updated: [...], unchanged: [...], errors: [...], source_url}`. A failed
   fetch or a page without a readable table returns 502 with a clear message.

Manual fallback: `POST /api/usage/prices/` with `model`, the five prices and an optional
`effective_from` (default now), `source = manual`.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/usage/summary/?period=today\|7d\|30d\|month\|custom&from=&to=&top=` | Totals, by model, by day, top conversations |
| GET | `/api/usage/prices/` | Current price per model and the full history |
| POST | `/api/usage/prices/` | Add a price version by hand |
| POST | `/api/usage/prices/refresh/` | Update prices from the official page |

Periods use the app's local time zone (`settings.TIME_ZONE`); `custom` takes inclusive
`from`/`to` dates, at most 366 days apart.

## UI

Sidebar "Assistant" groups two tabs: **Conversations** (`/conversations`) and **Usage**
(`/usage`; URLs stay flat, the module groups routes). The Usage page has a period selector, KPI cards (cost, input and
output tokens, cache hit share), a cost-by-day bar chart, a table by model, the top
conversations by cost (linked to the conversation list, prefiltered with `?search=`) and a Prices section (current table, history, "Update
prices", "Add price manually").

## Limitations

- No history before this feature ships: the assistant only logged token totals per turn
  in the server log, without a model or a usable timestamp per call, so nothing is
  backfilled.
- Haiku 5.5's higher tier for prompts over 100K tokens, batch, fast mode, data-residency
  multipliers and server tools (web search/fetch requests) are not priced.
- Partner platforms (Bedrock, Vertex) bill at their own prices; this assumes the
  first-party Claude API.
- The page parser follows the current table layout; if Anthropic changes it, refresh
  returns an error and manual entry still works.
