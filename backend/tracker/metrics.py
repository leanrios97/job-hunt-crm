"""Conversion metrics: which source or CV variant turns applications into responses,
interviews and offers.

Definitions (all counts are over the population below):

- Population: applications with `applied_at` set and a status other than `draft` (the
  built-in "not sent yet" status). Period `N` keeps the last N local days including today
  (`applied_at >= local_today() - (N - 1) days`); `all` has no lower bound.
- Stage levels: every stage of the catalog except the default one ("none"), in the
  configured order (`order`, then `id`). Inactive stages are levels only while some
  application still uses them.
- Level count: applications that reached *at least* that stage, i.e. whose
  `stage_reached` is not the default and sits at or after the level in the order.
- `responded`: applications whose `stage_reached` is not the default stage.
- `offers`: applications that reached at least the stage with key `offer` (when the
  catalog has one), or whose status key is `offer` or `hired`.
- `hired`: applications whose status key is `hired`.
- Rates: count / total as a number in 0..1, null when the total is 0.
"""

import datetime as dt

from django.db.models import Count, Exists, OuterRef, Q

from .models import ApplicationStage, JobApplication, Prospect, ProspectEvent, local_today

PERIODS = {"30": 30, "90": 90, "365": 365, "all": None}
DEFAULT_PERIOD = "all"
GROUP_FIELDS = {"source": ("source", "source__label"), "cv_variant": ("cv_variant", "cv_variant__name")}
DEFAULT_GROUP_BY = "source"

EXCLUDED_STATUS = "draft"
OFFER_STAGE = "offer"
OFFER_STATUSES = ("offer", "hired")
HIRED_STATUS = "hired"


def population(since):
    apps = JobApplication.objects.filter(applied_at__isnull=False).exclude(
        status_id=EXCLUDED_STATUS
    )
    return apps.filter(applied_at__gte=since) if since else apps


def period_start(period, today=None):
    days = PERIODS[period]
    if days is None:
        return None
    return (today or local_today()) - dt.timedelta(days=days - 1)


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


def _counters(levels):
    offer_stage = next((s for s in levels if s["key"] == OFFER_STAGE), None)
    offers = Q(status_id__in=OFFER_STATUSES)
    if offer_stage:
        offers |= _reached_at_least(offer_stage)
    counters = {
        "total": Count("id"),
        "responded": Count("id", filter=Q(stage_reached__is_default=False)),
        "offers": Count("id", filter=offers),
        "hired": Count("id", filter=Q(status_id=HIRED_STATUS)),
    }
    for index, stage in enumerate(levels):
        counters[f"stage_{index}"] = Count("id", filter=_reached_at_least(stage))
    return counters


def _rate(count, total):
    return count / total if total else None


def _row(counts, levels):
    total = counts["total"]
    return {
        "total": total,
        "responded": counts["responded"],
        "offers": counts["offers"],
        "hired": counts["hired"],
        "rates": {
            name: _rate(counts[name], total) for name in ("responded", "offers", "hired")
        },
        "funnel": [
            {
                "key": stage["key"],
                "count": counts[f"stage_{i}"],
                "rate": _rate(counts[f"stage_{i}"], total),
            }
            for i, stage in enumerate(levels)
        ],
    }


def _sort_key(group):
    # Biggest groups first; ties by label (falling back to the key), "no CV variant" last.
    name = group["label"] or (str(group["key"]) if group["key"] is not None else "")
    return (-group["total"], group["key"] is None, name.lower())


def conversion(period=DEFAULT_PERIOD, group_by=DEFAULT_GROUP_BY):
    today = local_today()
    since = period_start(period, today)
    levels = _stage_levels()
    counters = _counters(levels)
    apps = population(since)
    key_field, label_field = GROUP_FIELDS[group_by]

    # One GROUP BY query for every group, one aggregate for the overall row.
    groups = [
        {"key": counts[key_field], "label": counts[label_field], **_row(counts, levels)}
        for counts in apps.values(key_field, label_field).annotate(**counters).order_by()
    ]
    groups.sort(key=_sort_key)

    return {
        "period": period,
        "group_by": group_by,
        "today": today.isoformat(),
        "since": since.isoformat() if since else None,
        "stages": [
            {"key": s["key"], "label": s["label"], "is_active": s["is_active"]} for s in levels
        ],
        "groups": groups,
        "overall": _row(apps.aggregate(**counters), levels),
    }


# --- Outreach (prospects) ---------------------------------------------------
#
# Population: prospects with `sent_at` set (outreach that actually went out). Period `N`
# keeps `sent_at >= local_today() - (N - 1) days`, as for applications; `all` keeps every
# sent prospect.
#
# - `sent`: the population size.
# - `replied`: reached replied, call or converted. Counted from the current status
#   (replied / call / closed as converted) or from a reply or call event, so a prospect
#   that replied and was closed later still counts.
#   Source of truth: reply / call events are written only by the transitions in
#   tracker/prospects.py (the events API accepts notes only), so an event of those types
#   always means the prospect really reached that step. Counting them is safe.
# - `call`: status call, or a call event.
# - `converted`: closed with reason `converted`.
# - `reply_rate`: replied / sent in 0..1, null when nothing was sent.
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
    return {
        "sent": Count("id"),
        "replied": Count("id", filter=replied),
        "call": Count("id", filter=Q(status=Prospect.Status.CALL) | Q(had_call)),
        "converted": Count("id", filter=converted),
    }


def _prospect_row(counts):
    row = {name: counts.get(name) or 0 for name in ("sent", "replied", "call", "converted")}
    row["reply_rate"] = _rate(row["replied"], row["sent"])
    return row


def prospect_population(since):
    sent = Prospect.objects.filter(sent_at__isnull=False)
    return sent.filter(sent_at__gte=since) if since else sent


def prospects(period=DEFAULT_PERIOD):
    today = local_today()
    since = period_start(period, today)
    counters = _prospect_counters()
    population = prospect_population(since)

    def grouped(field, choices):
        found = {
            counts[field]: counts
            for counts in population.values(field).annotate(**counters).order_by()
        }
        return [{"key": key, **_prospect_row(found.get(key, {}))} for key in choices.values]

    return {
        "period": period,
        "today": today.isoformat(),
        "since": since.isoformat() if since else None,
        "by_segment": grouped("segment", Prospect.Segment),
        "by_channel": grouped("channel", Prospect.Channel),
        "overall": _prospect_row(population.aggregate(**counters)),
    }
