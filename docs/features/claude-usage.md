# Claude usage and cost

## Goal

Show how much the AI assistant spends on the Anthropic API: tokens and USD cost per
period, per model, per day and per conversation, priced with a versioned price table
the user can refresh from Anthropic's pricing page or edit by hand.

## Dependency direction

`usage` depends on `assistant`; `assistant` never imports `usage` (a test enforces it).

- The assistant only *reports* what each API call used (`ModelTurn.calls`). The `usage`
  app owns storage, prices and reports, so the chat code never knows about prices.
- Wiring: `usage.apps.UsageConfig.ready()` registers `usage.recording.record_calls` with
  `assistant.service.set_usage_recorder()`. `get_service()` builds the `ChatService` with
  whatever recorder is registered (none: nothing is recorded).
- Reports read conversation titles through `apps.get_model("assistant", "Conversation")`,
  joined on `thread_id`.
- `assistant/llm.py` keeps its own `CALL_FIELDS` / `PLAIN_KIND`; `usage/tests/test_contract.py`
  pins them to `usage.models.TOKEN_FIELDS` / `DEFAULT_KIND`.

## Data model (backend app `usage`)

`usage/models.py` owns the shared constants: `TOKEN_FIELDS`, `PRICE_FIELDS`, the
`TOKEN_PRICE_FIELDS` map between them, `CURRENCY` (`USD`), `DEFAULT_KIND` (`message`) and
`UNKNOWN_MODEL`.

**UsageRecord** - one row per billed model attempt:

| Field | Meaning |
| --- | --- |
| `created_at` | When the turn's usage was recorded |
| `model` | Model that ran the attempt (e.g. `claude-sonnet-5-5`) |
| `kind` | Attempt kind from the API: `message`, `fallback_message`, `compaction`, `advisor_message` |
| `input_tokens` | Uncached input tokens |
| `output_tokens` | Output tokens (thinking included) |
| `cache_creation_5m_input_tokens` / `cache_creation_1h_input_tokens` | Cache writes by TTL |
| `cache_read_input_tokens` | Cache hits and refreshes |
| `thread_id` | The assistant thread (cut to 64 characters). Not a foreign key: a first turn is recorded before its conversation row exists, and usage outlives a deleted conversation |

**ModelPrice** - one *version* of a model's prices per million tokens:
`input_per_mtok`, `output_per_mtok`, `cache_write_5m_per_mtok`, `cache_write_1h_per_mtok`,
`cache_read_per_mtok`, `currency` (always `USD`), `effective_from`, `source` (`seed`,
`manual`, `web`), `source_url` and `created_at`.

## Where usage is captured

`assistant/llm.py` is the single place a response arrives. It turns `usage` into one
entry per attempt:

- With `usage.iterations` (server-side fallback, compaction, advisor), one entry per
  iteration, priced at the model that ran it. Top-level `usage` only covers the attempt
  that produced the message, so it is not enough on its own.
- Otherwise one entry from the top-level `usage` and `message.model`.
- `usage.cache_creation.ephemeral_5m/1h_input_tokens` split the cache writes. Whatever the
  split does not account for (no split, or a split summing to less than
  `cache_creation_input_tokens`) counts as 5-minute writes.
- A call that fails after its stream started (connection drop, timeout, an error from
  `get_final_message()`) raises `AssistantError` carrying the calls read from the SDK's
  stream snapshot (`message_start` / `message_delta` usage), so its billed input is kept.

## When usage is recorded

`ChatService` collects every entry of the turn (from the graph's `usage` events and from
a failed call's `AssistantError.calls`) and calls the recorder **once, after the turn**:
in the worker's `finally`, right after the last conversation-index check and before the
lease is released and `done` is sent. Nothing is written inside the stream loop.

- The write waits at most 2 seconds for SQLite's lock (`PRAGMA busy_timeout` set for that
  write only; the CRM default is 20 s), so `done` is delayed by seconds at most.
- Recording never fails a turn. A lost write is logged at WARNING with the thread id and
  every call (model, kind, tokens), so the rows can be rebuilt from the log.
- The first time a process records a model no price version covers, it logs a WARNING.

**The report is a lower bound.** Not recorded: a call that fails before `message_start`
(nothing billed in practice), an unexpected non-API exception inside the call, a process
killed mid-turn, and a write lost to the lock wait (it is in the log, not in the report).

## How cost is computed

```
cost = ( input_tokens                   * input_per_mtok
       + output_tokens                  * output_per_mtok
       + cache_creation_5m_input_tokens * cache_write_5m_per_mtok
       + cache_creation_1h_input_tokens * cache_write_1h_per_mtok
       + cache_read_input_tokens        * cache_read_per_mtok ) / 1_000_000
```

Costs are computed when a report is asked for, never stored, so a corrected price
re-prices the past it covers. Every bucket (totals, model, day, conversation) is summed
from unrounded `Decimal` costs and rounded once, to six decimals, when the response is
built. Money leaves as a JSON number: a float holds six decimals exactly well below
$1e9, and the frontend formats and charts numbers.

## Price versioning rules

- A price row is never edited. A change is a new row.
- The price of a record is the row for its model with the greatest
  `effective_from <= record.created_at`. Rows dated in the future are stored but apply
  only from their date.
- A model matches a row with the same id, or that id followed only by a snapshot date or
  an alias: `-YYYYMMDD` or `-latest` (`claude-haiku-4-5-20251001` uses `claude-haiku-4-5`).
  A sibling version never borrows a family row: `claude-opus-5-6` does not use
  `claude-opus-5`.
- Records with no matching row cost 0 and are listed in `unpriced_models`.
- `(model, effective_from)` is unique.
- Seed: the prices on Anthropic's pricing page on 2026-11-03, `effective_from`
  2026-01-01 (before any record can exist), `source = seed`.

## "Update prices" flow

`POST /api/usage/prices/refresh/`

1. Fetch `https://platform.claude.com/docs/en/about-claude/pricing.md` (the Markdown
   version of the official pricing page). Bounded: 5 s per socket operation, 15 s in all
   (checked between 64 KB chunks), at most 2 MB, redirects followed only to https on
   `platform.claude.com`. Any violation is a 502.
2. Parse the "Model pricing" table (`usage/pricing_page.py`, unit-tested on a saved
   copy). The section is capped at 200,000 characters before any pattern runs, every
   pattern is bounded, and a price must be `$` + up to 5 digits and 6 decimals, at most
   $1000 / MTok; a row that breaks this is reported in `errors`. Retired models and Haiku
   5.5's "over 100,000 tokens" tier are skipped.
3. `prices.plan_changes(parsed, book, now)` (pure) decides, per model, when its page price
   starts:
   - a date the page gives in a footnote ("effective", "starting", "as of", "beginning" +
     "Month D, YYYY") that is in the future: the row is stored now with that date and
     applies from it;
   - such a date in the past and later than the row in effect now: that date;
   - otherwise now.
   It then compares with the row in effect at that start: same prices are `unchanged`;
   different prices (or a new model) add a `web` row. A different price for a start that
   already has a row is reported in `errors`, never written over.
4. Response: `{updated: [...], unchanged: [...], errors: [...], source_url}`; the server
   log line includes the errors. 502: the page could not be fetched or read. 409: a
   refresh is already running in this process, or another one saved the same version
   first.

Manual fallback: `POST /api/usage/prices/` with `model`, the five `*_per_mtok` prices and
an optional `effective_from` (default now), `source = manual`.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/usage/summary/?period=today\|7d\|30d\|month\|custom&from=&to=&top=` | Totals, by model, by day, top conversations |
| GET | `/api/usage/prices/` | Current price per model and the full history |
| POST | `/api/usage/prices/` | Add a price version by hand |
| POST | `/api/usage/prices/refresh/` | Update prices from the official page |

Periods (`usage/periods.py`) use the app's local time zone (`settings.TIME_ZONE`);
`custom` takes inclusive `from`/`to` dates, at most 366 days apart.

## UI

Sidebar "Assistant" groups two tabs: **Conversations** (`/conversations`) and **Usage**
(`/usage`; URLs stay flat, the module groups routes). The Usage page has a period
selector, KPI cards (cost, input and output tokens, cache hit share), a cost-by-day bar
chart, a table by model, the top conversations by cost (linked to the conversation list,
prefiltered with `?search=`) and a Prices section (current table, history, "Update
prices", "Add price manually"). Adding or refreshing prices invalidates every summary and
the price table (`usage:prices`).

## Limitations

- No history before this feature ships: the assistant only logged token totals per turn
  in the server log, without a model or a usable timestamp per call, so nothing is
  backfilled.
- The report is a lower bound (see "When usage is recorded").
- Haiku 5.5's higher tier for prompts over 100K tokens, batch, fast mode, data-residency
  multipliers and server tools (web search/fetch requests) are not priced.
- Partner platforms (Bedrock, Vertex) bill at their own prices; this assumes the
  first-party Claude API.
- The page parser follows the current table layout; if Anthropic changes it, refresh
  returns an error and manual entry still works.
