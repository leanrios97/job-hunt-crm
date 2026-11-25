"""Conversion metrics: which source, CV variant, work mode, seniority or company turns
applications into responses, interviews and offers.

Definitions (all counts are over the population below):

- Population: applications with `applied_at` set and a status other than `draft` (the
  built-in "not sent yet" status). Period `N` keeps the last N local days including today
  (`applied_at >= local_today() - (N - 1) days`); `all` has no lower bound.
- Mature cohort (`min_age_days`, default 0): keeps only applications with
  `applied_at <= today - min_age_days`, so recent applications that had no time to be
  answered do not drag the rates down. It restricts the whole population (groups, overall
  row, funnel and the previous window); `population_total` reports the size before it and
  `matured_total` the size after it.
- Stage levels: every stage of the catalog except the default one ("none"), in the
  configured order (`order`, then `id`). Inactive stages are levels only while some
  application still uses them.
- Level count: applications that reached *at least* that stage, i.e. whose
  `stage_reached` is not the default and sits at or after the level in the order.
- `responded`: applications whose `stage_reached` is not the default stage OR that have
  any response-type event (response_received, interview, offer, rejection). Funnel level
  counts only look at `stage_reached`.
- `offers`: applications that reached at least the stage with key `offer` (when the
  catalog has one), or whose status key is `offer` or `hired`.
- `hired`: applications whose status key is `hired`.
- Rates: count / total as a number in 0..1, null when the denominator is 0.
- Funnel `step_rate`: level count / previous level count (the first level is compared to
  `total`); null when the denominator is 0.
- `hired_rate` = hired / total; `offer_to_hired_rate` = hired / offers.
- `small_sample`: true when `total` is below SMALL_SAMPLE_THRESHOLD; rates over so few
  rows are noise and the UI should say so. Outreach rows use the same threshold on `sent`.
- Time to first response: for each application with at least one response-type event
  (response_received, interview, offer, rejection; a rejection is an answer too), the days
  between `applied_at` and the date of the EARLIEST such event, never below 0. Applications
  whose response is only recorded through `stage_reached` have no date and are not part of
  the sample. Reported as median and mean (1 decimal) plus `sample_size`; null when empty.
- Period over period: for periods 30/90/365 the immediately preceding window of the same
  length (`previous`, overall row only) and `deltas` for the headline rates; `all` has none.
  A delta is `{current, previous, absolute, pct_points}`, null when either rate is null.
"""

import datetime as dt
import statistics

from django.db.models import Count, Exists, OuterRef, Q, Subquery

from .models import (
    AppSettings,
    ApplicationEvent,
    ApplicationStage,
    JobApplication,
    Prospect,
    ProspectEvent,
    local_today,
)

PERIODS = {"30": 30, "90": 90, "365": 365, "all": None}
DEFAULT_PERIOD = "all"
GROUP_FIELDS = {
    "source": ("source", "source__label"),
    "cv_variant": ("cv_variant", "cv_variant__name"),
    "work_mode": ("work_mode", "work_mode"),
    "seniority": ("seniority", "seniority"),
    "company": ("company", "company__name"),
}
DEFAULT_GROUP_BY = "source"
UNSPECIFIED = "unspecified"
_CHOICE_LABELS = {
    "work_mode": dict(JobApplication.WorkMode.choices),
    "seniority": dict(JobApplication.Seniority.choices),
}

MAX_MIN_AGE_DAYS = 3650
SMALL_SAMPLE_THRESHOLD = 10

EXCLUDED_STATUS = "draft"
OFFER_STAGE = "offer"
OFFER_STATUSES = ("offer", "hired")
HIRED_STATUS = "hired"
RESPONSE_EVENT_TYPES = (
    ApplicationEvent.EventType.RESPONSE_RECEIVED,
    ApplicationEvent.EventType.INTERVIEW,
    ApplicationEvent.EventType.OFFER,
    ApplicationEvent.EventType.REJECTION,
)
APPLICATION_RATES = ("responded", "offers", "hired")
PROSPECT_RATES = ("reply_rate", "converted_rate", "call_rate")


def population(since, until=None, max_applied_at=None):
    """Sent applications applied in [since, until]; `max_applied_at` is the mature cutoff."""
    apps = JobApplication.objects.filter(applied_at__isnull=False).exclude(
        status_id=EXCLUDED_STATUS
    )
    if since:
        apps = apps.filter(applied_at__gte=since)
    if until:
        apps = apps.filter(applied_at__lte=until)
    if max_applied_at:
        apps = apps.filter(applied_at__lte=max_applied_at)
    return apps


def period_start(period, today=None):
    days = PERIODS[period]
    if days is None:
        return None
    return (today or local_today()) - dt.timedelta(days=days - 1)


def previous_window(period, today=None):
    """(since, until) of the window right before the period, same length; None for `all`."""
    since = period_start(period, today)
    if since is None:
        return None
    return since - dt.timedelta(days=PERIODS[period]), since - dt.timedelta(days=1)


def _stage_levels():
    """Non-default stages in catalog order; inactive ones only while in use."""
    used = Count("applications")
    return list(
        ApplicationStage.objects.filter(is_default=False)
        .annotate(usage=used)
        .filter(Q(is_active=True) | Q(usage__gt=0))
        .order_by("order", "id")
        .values("id", "key", "label", "order", "is_active")
    )


def _reached_at_least(stage):
    """`stage_reached` is a non-default stage at or after `stage` in the (order, id) order."""
    later = Q(stage_reached__order__gt=stage["order"]) | Q(
        stage_reached__order=stage["order"], stage_reached__id__gte=stage["id"]
    )
    return later & Q(stage_reached__is_default=False)


def _response_events():
    return ApplicationEvent.objects.filter(
        application=OuterRef("pk"), event_type__in=RESPONSE_EVENT_TYPES
    )


def _responded_q():
    """Reached a stage, or has a response-type event."""
    return Q(stage_reached__is_default=False) | Q(Exists(_response_events()))


def _counters(levels):
    offer_stage = next((s for s in levels if s["key"] == OFFER_STAGE), None)
    offers = Q(status_id__in=OFFER_STATUSES)
    if offer_stage:
        offers |= _reached_at_least(offer_stage)
    counters = {
        "total": Count("id"),
        "responded": Count("id", filter=_responded_q()),
        "offers": Count("id", filter=offers),
        "hired": Count("id", filter=Q(status_id=HIRED_STATUS)),
    }
    for index, stage in enumerate(levels):
        counters[f"stage_{index}"] = Count("id", filter=_reached_at_least(stage))
    return counters


def _rate(count, total):
    return count / total if total else None


def _ttr_summary(days):
    if not days:
        return {"median_days": None, "mean_days": None, "sample_size": 0}
    return {
        "median_days": round(statistics.median(days), 1),
        "mean_days": round(statistics.fmean(days), 1),
        "sample_size": len(days),
    }


def _row(counts, levels, response_days=()):
    total = counts["total"]
    funnel = []
    previous_count = total
    for i, stage in enumerate(levels):
        count = counts[f"stage_{i}"]
        funnel.append(
            {
                "key": stage["key"],
                "count": count,
                "rate": _rate(count, total),
                "step_rate": _rate(count, previous_count),
            }
        )
        previous_count = count
    return {
        "total": total,
        "small_sample": total < SMALL_SAMPLE_THRESHOLD,
        "responded": counts["responded"],
        "offers": counts["offers"],
        "hired": counts["hired"],
        "rates": {name: _rate(counts[name], total) for name in APPLICATION_RATES},
        "hired_rate": _rate(counts["hired"], total),
        "offer_to_hired_rate": _rate(counts["hired"], counts["offers"]),
        "time_to_response": _ttr_summary(list(response_days)),
        "funnel": funnel,
    }


def _identity(group_by, key, label):
    """Stable (key, label) of a group; blank values become the `unspecified` bucket."""
    if group_by in _CHOICE_LABELS:
        return (key or None), (_CHOICE_LABELS[group_by].get(key, key) if key else UNSPECIFIED)
    if group_by == "company":
        return key, label or UNSPECIFIED
    return key, label


def _sort_key(group):
    # Biggest groups first; ties by label (falling back to the key), "no CV variant" last.
    name = group["label"] or (str(group["key"]) if group["key"] is not None else "")
    return (-group["total"], group["key"] is None, name.lower())


def _first_response_days(apps, group_by):
    """[(group key, days from applied_at to the first response event)] in one query."""
    key_field, label_field = GROUP_FIELDS[group_by]
    first_response = Subquery(
        _response_events().order_by("date").values("date")[:1]
    )
    rows = (
        apps.annotate(first_response=first_response)
        .filter(first_response__isnull=False)
        .order_by()
        .values_list(key_field, label_field, "applied_at", "first_response")
    )
    return [
        (_identity(group_by, key, label)[0], max((responded - applied).days, 0))
        for key, label, applied, responded in rows
    ]


def delta(current, previous):
    """Change of a rate: absolute (fraction) and in percentage points; null if unknown."""
    if current is None or previous is None:
        absolute = points = None
    else:
        absolute = current - previous
        points = round(absolute * 100, 2)
    return {"current": current, "previous": previous, "absolute": absolute, "pct_points": points}


def _deltas(current, previous, names):
    return {name: delta(current[name], previous[name]) for name in names}


def conversion(period=DEFAULT_PERIOD, group_by=DEFAULT_GROUP_BY, min_age_days=0):
    today = local_today()
    since = period_start(period, today)
    levels = _stage_levels()
    counters = _counters(levels)
    cutoff = today - dt.timedelta(days=min_age_days) if min_age_days else None
    apps = population(since, max_applied_at=cutoff)
    key_field, label_field = GROUP_FIELDS[group_by]

    # One GROUP BY query for every group, one aggregate for the overall row, one query
    # with the first-response dates for every group at once.
    response_days = _first_response_days(apps, group_by)
    by_group = {}
    for key, days in response_days:
        by_group.setdefault(key, []).append(days)

    groups = []
    for counts in apps.values(key_field, label_field).annotate(**counters).order_by():
        key, label = _identity(group_by, counts[key_field], counts[label_field])
        groups.append({"key": key, "label": label, **_row(counts, levels, by_group.get(key, ()))})
    groups.sort(key=_sort_key)

    overall_counts = apps.aggregate(**counters)
    overall = _row(overall_counts, levels, [days for _, days in response_days])
    matured_total = overall["total"]
    population_total = population(since).count() if cutoff else matured_total

    previous = deltas = None
    window = previous_window(period, today)
    if window:
        prev_since, prev_until = window
        prev_apps = population(prev_since, until=prev_until, max_applied_at=cutoff)
        prev_days = [days for _, days in _first_response_days(prev_apps, group_by)]
        prev_row = _row(prev_apps.aggregate(**counters), levels, prev_days)
        previous = {
            "since": prev_since.isoformat(),
            "until": prev_until.isoformat(),
            "overall": prev_row,
        }
        deltas = _deltas(overall["rates"], prev_row["rates"], APPLICATION_RATES)

    return {
        "period": period,
        "group_by": group_by,
        "min_age_days": min_age_days,
        "population_total": population_total,
        "matured_total": matured_total,
        "today": today.isoformat(),
        "since": since.isoformat() if since else None,
        "stages": [
            {"key": s["key"], "label": s["label"], "is_active": s["is_active"]} for s in levels
        ],
        "groups": groups,
        "overall": overall,
        "previous": previous,
        "deltas": deltas,
    }


# --- Outreach (prospects) ---------------------------------------------------
#
# Population: prospects with `sent_at` set (outreach that actually went out). Period `N`
# keeps `sent_at >= local_today() - (N - 1) days`, as for applications; `all` keeps every
# sent prospect. For periods 30/90/365 `previous` (overall row only) and `deltas` of
# reply_rate / converted_rate / call_rate compare with the preceding window of equal length.
#
# - `sent`: the population size. `small_sample`: sent < SMALL_SAMPLE_THRESHOLD.
# - `replied`: reached replied, call or converted. Counted from the current status
#   (replied / call / closed as converted) or from a reply or call event, so a prospect
#   that replied and was closed later still counts.
#   Source of truth: reply / call events are written only by the transitions in
#   tracker/prospects.py (the events API accepts notes only), so an event of those types
#   always means the prospect really reached that step. Counting them is safe.
# - `call`: status call, or a call event.
# - `converted`: closed with reason `converted`.
# - `reply_rate`, `call_rate`, `converted_rate`: count / sent in 0..1, null when nothing
#   was sent.
# - Follow-up effectiveness (`follow_up_1`, `follow_up_2`, each {sent, replied, rate}):
#   `sent` = prospects that received that follow-up (`follow_up_N_at` set). `replied` =
#   those with a REPLY event dated on/after `follow_up_N_at` and strictly before the next
#   follow-up date (`follow_up_2_at` for follow-up 1; no upper bound when it was never sent,
#   and none for follow-up 2). A reply before `follow_up_1_at` answered the first message
#   and is attributed to neither. Only reply events count (not call or note events), and
#   the dates are the ProspectEvent dates, not the current status.
#
# Rows list every segment / channel in its fixed choice order, zeros included.


def _prospect_counters():
    events = ProspectEvent.objects.filter(prospect=OuterRef("pk"))
    reply_types = (ProspectEvent.EventType.REPLY, ProspectEvent.EventType.CALL)
    had_reply = Exists(events.filter(event_type__in=reply_types))
    had_call = Exists(events.filter(event_type=ProspectEvent.EventType.CALL))
    converted = Q(close_reason=Prospect.CloseReason.CONVERTED)
    replied = (
        Q(status__in=(Prospect.Status.REPLIED, Prospect.Status.CALL)) | converted | Q(had_reply)
    )

    replies = events.filter(event_type=ProspectEvent.EventType.REPLY)
    after_fu1 = replies.filter(date__gte=OuterRef("follow_up_1_at"))
    between = after_fu1.filter(date__lt=OuterRef("follow_up_2_at"))
    after_fu2 = replies.filter(date__gte=OuterRef("follow_up_2_at"))
    fu1 = Q(follow_up_1_at__isnull=False)
    fu2 = Q(follow_up_2_at__isnull=False)
    replied_fu1 = fu1 & (
        (~fu2 & Q(Exists(after_fu1))) | (fu2 & Q(Exists(between)))
    )
    replied_fu2 = fu2 & Q(Exists(after_fu2))

    return {
        "sent": Count("id"),
        "replied": Count("id", filter=replied),
        "call": Count("id", filter=Q(status=Prospect.Status.CALL) | Q(had_call)),
        "converted": Count("id", filter=converted),
        "fu1_sent": Count("id", filter=fu1),
        "fu1_replied": Count("id", filter=replied_fu1),
        "fu2_sent": Count("id", filter=fu2),
        "fu2_replied": Count("id", filter=replied_fu2),
    }


def _follow_up(counts, number):
    sent = counts.get(f"fu{number}_sent") or 0
    replied = counts.get(f"fu{number}_replied") or 0
    return {"sent": sent, "replied": replied, "rate": _rate(replied, sent)}


def _prospect_row(counts):
    row = {name: counts.get(name) or 0 for name in ("sent", "replied", "call", "converted")}
    row["small_sample"] = row["sent"] < SMALL_SAMPLE_THRESHOLD
    row["reply_rate"] = _rate(row["replied"], row["sent"])
    row["converted_rate"] = _rate(row["converted"], row["sent"])
    row["call_rate"] = _rate(row["call"], row["sent"])
    row["follow_up_1"] = _follow_up(counts, 1)
    row["follow_up_2"] = _follow_up(counts, 2)
    return row


def prospect_population(since, until=None):
    sent = Prospect.objects.filter(sent_at__isnull=False)
    if since:
        sent = sent.filter(sent_at__gte=since)
    if until:
        sent = sent.filter(sent_at__lte=until)
    return sent


def prospects(period=DEFAULT_PERIOD):
    today = local_today()
    since = period_start(period, today)
    counters = _prospect_counters()
    pop = prospect_population(since)

    def grouped(field, choices):
        found = {
            counts[field]: counts for counts in pop.values(field).annotate(**counters).order_by()
        }
        return [{"key": key, **_prospect_row(found.get(key, {}))} for key in choices.values]

    overall = _prospect_row(pop.aggregate(**counters))
    previous = deltas = None
    window = previous_window(period, today)
    if window:
        prev_since, prev_until = window
        prev_row = _prospect_row(prospect_population(prev_since, prev_until).aggregate(**counters))
        previous = {
            "since": prev_since.isoformat(),
            "until": prev_until.isoformat(),
            "overall": prev_row,
        }
        deltas = _deltas(overall, prev_row, PROSPECT_RATES)

    return {
        "period": period,
        "today": today.isoformat(),
        "since": since.isoformat() if since else None,
        "by_segment": grouped("segment", Prospect.Segment),
        "by_channel": grouped("channel", Prospect.Channel),
        "overall": overall,
        "previous": previous,
        "deltas": deltas,
    }


# --- Dashboard KPIs ------------------------------------------------------------
#
# - `active_count`: applications whose status has `counts_as_active`.
# - `response_rate_90d`: responded / total over the last 90 days (same population and
#   `responded` definition as the conversion metrics) with the previous 90 days.
# - Ghosting: active applications (status `counts_as_active`) applied `X` or more days ago
#   (`applied_at <= today - X`, X = the configured stale days) with no response-type event
#   and the default `stage_reached`: nobody ever answered them. Differs from "stale", which
#   is about the last contact of any kind.
# - Prospects block: counts per status (every status, zeros included), overdue open
#   next actions (`next_action_due < today`) and closed prospects per close reason.


def active_count():
    return JobApplication.objects.filter(status__counts_as_active=True).count()


def _response_counts(apps):
    return apps.aggregate(total=Count("id"), responded=Count("id", filter=_responded_q()))


def response_rate_90d(today=None):
    today = today or local_today()
    since = period_start("90", today)
    prev_since, prev_until = previous_window("90", today)
    current = _response_counts(population(since))
    previous = _response_counts(population(prev_since, until=prev_until))
    rate = _rate(current["responded"], current["total"])
    previous_rate = _rate(previous["responded"], previous["total"])
    change = delta(rate, previous_rate)
    return {
        "total": current["total"],
        "responded": current["responded"],
        "rate": rate,
        "previous_total": previous["total"],
        "previous_responded": previous["responded"],
        "previous_rate": previous_rate,
        "delta": change["absolute"],
        "delta_pct_points": change["pct_points"],
    }


def ghosting_queryset(today=None):
    """Silent active applications at least the configured stale days old; see the notes above.

    Shared by the dashboard count and the `ghosted` applications list filter.
    Returns (queryset, days).
    """
    today = today or local_today()
    days = AppSettings.current_stale_after_days()
    queryset = JobApplication.objects.filter(
        status__counts_as_active=True,
        applied_at__isnull=False,
        applied_at__lte=today - dt.timedelta(days=days),
        stage_reached__is_default=True,
    ).exclude(Exists(_response_events()))
    return queryset, days


def ghosting(today=None):
    """(count, days): silent active applications at least `days` old; see the notes above."""
    queryset, days = ghosting_queryset(today)
    return queryset.count(), days


def prospects_summary(today=None):
    today = today or local_today()
    status_counts = dict(Prospect.objects.values_list("status").annotate(n=Count("id")).order_by())
    closed = dict(
        Prospect.objects.filter(status=Prospect.Status.CLOSED)
        .values_list("close_reason")
        .annotate(n=Count("id"))
        .order_by()
    )
    return {
        "pipeline": {status: status_counts.get(status, 0) for status in Prospect.Status.values},
        "overdue_count": Prospect.objects.with_next_action()
        .filter(next_action_due__lt=today)
        .count(),
        "close_reasons": {
            reason: closed.get(reason, 0) for reason in Prospect.CloseReason.values
        },
    }
