"""Prospect status transitions: the follow-up cadence of a cold outreach thread.

researched -> sent -> follow_up_1 -> follow_up_2 -> replied -> call -> closed

- Mark sent (from researched): `sent_at`, follow up 5 days later.
- Follow-up (from sent, then follow_up_1): `follow_up_1_at` + 7 days, then
  `follow_up_2_at` + 10 days with a "close if no reply" suggestion.
- Reply (after sending): answer the same day.
- Call (after sending or a reply): the reminder is cleared; the call is the next step.
- Close (from any open status): needs a reason other than `converted` and clears the
  reminder. Converting goes through `convert()`, which also creates the application.

Every transition logs a ProspectEvent dated as the transition. Dates default to
local_today() and may be in the past (logging what already happened), never the future,
and never before the previous cadence date (follow-up 1 >= sent, follow-up 2 >=
follow-up 1, reply and call >= sent).

Transitions are the only writers of the cadence fields (`sent_at`, `follow_up_*_at`),
the status and the non-note events; the CRUD API cannot set them.
"""

import datetime as dt

from django.db import transaction
from django.db.models import Max

from .models import (
    ApplicationSource,
    ApplicationStatus,
    JobApplication,
    Prospect,
    ProspectEvent,
    local_today,
)

Status = Prospect.Status
EventType = ProspectEvent.EventType

FIRST_FOLLOW_UP_AFTER_DAYS = 5
SECOND_FOLLOW_UP_AFTER_DAYS = 7
CLOSE_AFTER_DAYS = 10

FOLLOW_UP_ACTION = "Follow up"
CLOSE_ACTION = "Close if no reply"
ANSWER_ACTION = "Answer the reply"

SENT_STATUSES = (Status.SENT, Status.FOLLOW_UP_1, Status.FOLLOW_UP_2)

OUTREACH_SOURCE = "outreach"
CONVERTED_STATUS = "applied"


class TransitionError(Exception):
    """The transition is not allowed; `field` names the offending input, if any."""

    def __init__(self, message, field="detail"):
        super().__init__(message)
        self.field = field


def _check_date(date, not_before=None, after_what=""):
    date = date or local_today()
    if date > local_today():
        raise TransitionError("The date cannot be in the future.", field="date")
    if not_before is not None and date < not_before:
        raise TransitionError(
            f"The date cannot be before the {after_what} ({not_before:%d/%m/%Y}).", field="date"
        )
    return date


def _require(prospect, allowed, action):
    if prospect.status not in allowed:
        raise TransitionError(f'Cannot {action} a prospect with status "{prospect.status}".')


def _apply(prospect, *, status, event_type, date, description="", next_action="",
           due=None, **fields):
    prospect.status = status
    prospect.next_action = next_action
    prospect.next_action_due = due
    for name, value in fields.items():
        setattr(prospect, name, value)
    prospect.save()
    ProspectEvent.objects.create(
        prospect=prospect,
        contact_id=prospect.contact_id,
        date=date,
        event_type=event_type,
        description=description,
    )
    return prospect


@transaction.atomic
def mark_sent(prospect, date=None):
    _require(prospect, (Status.RESEARCHED,), "mark as sent")
    date = _check_date(date)
    return _apply(
        prospect,
        status=Status.SENT,
        event_type=EventType.SENT,
        date=date,
        sent_at=date,
        next_action=FOLLOW_UP_ACTION,
        due=date + dt.timedelta(days=FIRST_FOLLOW_UP_AFTER_DAYS),
    )


@transaction.atomic
def log_follow_up(prospect, date=None):
    _require(prospect, (Status.SENT, Status.FOLLOW_UP_1), "log a follow-up for")
    if prospect.status == Status.SENT:
        date = _check_date(date, prospect.sent_at, "message was sent")
        return _apply(
            prospect,
            status=Status.FOLLOW_UP_1,
            event_type=EventType.FOLLOW_UP,
            date=date,
            description="Follow-up 1",
            follow_up_1_at=date,
            next_action=FOLLOW_UP_ACTION,
            due=date + dt.timedelta(days=SECOND_FOLLOW_UP_AFTER_DAYS),
        )
    date = _check_date(date, prospect.follow_up_1_at, "first follow-up")
    return _apply(
        prospect,
        status=Status.FOLLOW_UP_2,
        event_type=EventType.FOLLOW_UP,
        date=date,
        description="Follow-up 2",
        follow_up_2_at=date,
        next_action=CLOSE_ACTION,
        due=date + dt.timedelta(days=CLOSE_AFTER_DAYS),
    )


@transaction.atomic
def mark_replied(prospect, date=None):
    _require(prospect, SENT_STATUSES, "log a reply for")
    date = _check_date(date, prospect.sent_at, "message was sent")
    return _apply(
        prospect,
        status=Status.REPLIED,
        event_type=EventType.REPLY,
        date=date,
        next_action=ANSWER_ACTION,
        due=date,
    )


@transaction.atomic
def mark_call(prospect, date=None):
    _require(prospect, (*SENT_STATUSES, Status.REPLIED), "log a call for")
    date = _check_date(date, prospect.sent_at, "message was sent")
    return _apply(prospect, status=Status.CALL, event_type=EventType.CALL, date=date)


@transaction.atomic
def close(prospect, close_reason, date=None):
    if prospect.status == Status.CLOSED:
        raise TransitionError("The prospect is already closed.")
    if close_reason == Prospect.CloseReason.CONVERTED:
        raise TransitionError(
            "Convert the prospect to an application instead.", field="close_reason"
        )
    if close_reason not in Prospect.CloseReason.values:
        raise TransitionError("Choose a close reason.", field="close_reason")
    date = _check_date(date)
    return _apply(
        prospect,
        status=Status.CLOSED,
        event_type=EventType.CLOSED,
        date=date,
        description=Prospect.CloseReason(close_reason).label,
        close_reason=close_reason,
    )


def _outreach_source():
    """The `outreach` source. Not a built-in: created, ordered last, when a DB lacks it.

    Created with a blank label, so the UI shows its translation (`choices.source.outreach`);
    an existing row (e.g. one typed in Settings) is used as is.
    """
    top = ApplicationSource.objects.aggregate(top=Max("order"))["top"]
    source, _ = ApplicationSource.objects.get_or_create(
        key=OUTREACH_SOURCE,
        defaults={"label": "", "order": 0 if top is None else top + 1},
    )
    return source


def convert(prospect_id, position_title):
    """Create the application for a prospect, link it and close the prospect as converted.

    Idempotent: returns (application, created). When the prospect is already linked to an
    application, that one is returned and nothing changes. Otherwise only an open prospect
    converts: a closed one (any reason, including "converted" whose application was later
    deleted) is refused.

    Concurrency: select_for_update() is a no-op on SQLite. What prevents duplicates is the
    atomic block plus SQLite's single writer lock: the second request's write waits for (or
    fails on) the first transaction, then re-reads the prospect already linked. On a
    backend with row locks, select_for_update() gives the same guarantee explicitly.
    """
    position_title = (position_title or "").strip()
    if not position_title:
        raise TransitionError("A position title is required.", field="position_title")

    with transaction.atomic():
        prospect = Prospect.objects.select_for_update().get(pk=prospect_id)
        if prospect.application_id is not None:
            return prospect.application, False
        if prospect.status == Status.CLOSED:
            raise TransitionError("A closed prospect cannot be converted to an application.")

        status = ApplicationStatus.objects.filter(key=CONVERTED_STATUS).first()
        if status is None:
            raise TransitionError(f'The "{CONVERTED_STATUS}" status is missing from Settings.')
        application = JobApplication.objects.create(
            company_id=prospect.company_id,
            position_title=position_title,
            source=_outreach_source(),
            status=status,
            # applied_at keeps the model default (local_today), as for any new application.
        )
        if prospect.contact_id:
            application.contacts.add(prospect.contact_id)

        _apply(
            prospect,
            status=Status.CLOSED,
            event_type=EventType.CONVERTED,
            date=local_today(),
            description=position_title,
            close_reason=Prospect.CloseReason.CONVERTED,
            application=application,
        )
        return application, True
