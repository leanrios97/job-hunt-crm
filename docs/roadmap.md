# Roadmap

Prioritized plan, highest first. Each item lists why it matters, what it covers and the notes that shape it. Smaller unscheduled ideas are in the README's [Roadmap](../README.md#roadmap) section.

| # | Item | State |
| --- | --- | --- |
| 1 | [Posting data on applications](#1-posting-data-on-applications) | In progress |
| 2 | [Opportunities inbox](#2-opportunities-inbox-job-discovery-agent) | MVP done (Get on Board); next: Tavily |
| 3 | [Dashboard trends](#3-dashboard-trends) | Planned |
| 4 | [Assistant: postings, CV tailoring, interview prep](#4-assistant-postings-cv-tailoring-interview-prep) | Planned |
| 5 | [Interviews](#5-interviews) | Planned |
| 6 | [Architecture diagrams](#6-architecture-diagrams) | Done |

## 1. Posting data on applications

**Status:** in progress.

**Why.** An application today stores the position, a link and a free-text `salary_expectation`, but not what the posting itself offered. Without that, two offers cannot be compared, and the salary on the posting cannot be checked against your own expectation.

**Scope.**

- Salary range from the posting, with currency and period, kept apart from your own expectation.
- Work mode, location and seniority.
- A job description field, so the posting text survives when the link goes offline.

## 2. Opportunities inbox (job discovery agent)

**Status:** MVP done (Get on Board); next: Tavily. How it works: [docs/features/opportunities.md](features/opportunities.md).

**Why.** Finding postings is manual today. A daily inbox of postings that already match the master CV, with the reason for each match, turns discovery into review.

**Scope.**

- **Sources:**
  - [Get on Board](https://www.getonbrd.com/) public API: LatAm tech jobs, no authentication.
  - A watchlist of company boards on the public posting APIs of Greenhouse, Lever and Ashby.
  - Tavily search (1,000 free credits per month, with date and domain filters) for postings buried in LinkedIn posts and careers pages.
  - Serper (2,500 one-time free queries) as a fallback search provider.
- **Pipeline:** fetch, deduplicate by URL, score the fit against the master CV with Claude (score plus reasons; the cost is recorded in the `usage` module like the assistant's), then put the result in the inbox.
- **Actions:**
  - *Apply* converts the opportunity into an application, prefilled from the posting.
  - *Dismiss* stores a reason, which tunes future filtering.

**Notes.**

- Needs a scheduler. Today the only periodic job is the backup loop container (`backend/backup-loop.sh`).
- A daily spend cap on the scoring calls.
- **Never scrape LinkedIn.** Its User Agreement bans scraping (see also *hiQ Labs v. LinkedIn*). Only search-result snippets and URLs are used.
- Google Custom Search JSON API is not an option: it is closed to new customers and shuts down on January 1, 2027.

## 3. Dashboard trends

**Why.** The dashboard and metrics pages show counts and tables only. They do not show whether the search is improving week over week.

**Scope.**

- Response rate and ghosting rate trend per week.
- Time to first response.
- A weekly goal (for example, applications sent) with progress.
- A visual funnel from applied to offer.

## 4. Assistant: postings, CV tailoring, interview prep

**Why.** The assistant can already read and write the CRM, but the most time-consuming steps around an application still happen outside it.

**Scope.**

- Read a job posting URL and create the application from it.
- Tailor a CV variant to a posting. Today the assistant has no tools for the profile or CV variants, so this needs read and write tools for the `resume` app first.
- Interview preparation from the application, its posting and its timeline.

## 5. Interviews

**Why.** Interviews are logged today as `interview` timeline events, which have a date, an optional contact and a description, but no time, round or prep notes.

**Scope.**

- Interview time, round, interviewer (a contact) and prep notes.
- `.ics` export, so an interview can be added to any calendar.

## 6. Architecture diagrams

**Status:** done.

Mermaid diagrams in the README's [Architecture](../README.md#architecture) section: containers and data, core data model, one assistant chat turn, and the application status lifecycle.

## Backlog from external review

Unscheduled ideas taken from reviewing [job-seeker](https://github.com/galiprandi/job-seeker): reusable answer bank, hard must-have filters, writing-style profile for recruiter replies, referral source, ADRs in the repo. Details (in Spanish): [docs/analisis/job-seeker-ideas.md](analisis/job-seeker-ideas.md).

## Out of scope for now

- **Prospects module:** frozen pending a decision on its purpose. No new features until that is settled; it keeps working as it is.
