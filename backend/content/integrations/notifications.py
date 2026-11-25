"""Bell notifications for the content module (the adapter to `tracker.Notification`).

Three kinds, each pointing at a content record by a weak reference (`content_target_id`, no
foreign key; which table it means follows from the kind):

- publication due today: a scheduled variant whose scheduled day is today (target: variant).
- publication overdue: a scheduled variant whose scheduled day is before today (target: variant).
- production overdue: a piece, not produced, whose production date is before today (target: piece).

As with the other kinds, rows are only created by `sync()` (run when the bell is listed) and
`visible_q()` re-evaluates the condition on every read: publishing or rescheduling the
variant, producing or rescheduling the piece, or deleting either makes the row disappear
without touching it. `reference_date` is the scheduled/production day the row was raised
for, so moving the date raises a new row and a dismissal is final for that date.

"Overdue" here is by calendar day (settings.TIME_ZONE): a publication scheduled for earlier
today is still "due today" until midnight. The roadmap counts it overdue as soon as the
time passes; the bell waits for the day to end so one publication is never both.
"""

from django.db.models import Exists, OuterRef, Q
from django.db.models.functions import TruncDate

from tracker.models import Notification

from .. import clock
from ..models import Piece, PlatformVariant

DUE_TODAY = Notification.Kind.CONTENT_PUBLICATION_DUE_TODAY
OVERDUE = Notification.Kind.CONTENT_PUBLICATION_OVERDUE
PRODUCTION = Notification.Kind.CONTENT_PRODUCTION_OVERDUE
KINDS = (DUE_TODAY, OVERDUE, PRODUCTION)


def _scheduled_variants():
    return PlatformVariant.objects.filter(status=PlatformVariant.Status.SCHEDULED).annotate(
        day=TruncDate("scheduled_at")
    )


def visible_q():
    """Q over Notification: the content rows whose condition still holds right now."""
    today = clock.today()
    variant_on_its_day = Exists(
        _scheduled_variants().filter(pk=OuterRef("content_target_id"), day=OuterRef("reference_date"))
    )
    piece_on_its_day = Exists(
        Piece.objects.filter(
            pk=OuterRef("content_target_id"),
            production_done=False,
            production_date=OuterRef("reference_date"),
        )
    )
    return (
        (Q(kind=DUE_TODAY, reference_date=today) & variant_on_its_day)
        | (Q(kind=OVERDUE, reference_date__lt=today) & variant_on_its_day)
        | (Q(kind=PRODUCTION, reference_date__lt=today) & piece_on_its_day)
    )


def sync():
    """Creates the content notifications that are due. Idempotent. Returns how many."""
    today = clock.today()
    wanted = []
    for pk, day in _scheduled_variants().filter(day__lte=today).values_list("pk", "day"):
        wanted.append((DUE_TODAY if day == today else OVERDUE, pk, day))
    pieces = Piece.objects.filter(production_done=False, production_date__lt=today)
    for pk, day in pieces.values_list("pk", "production_date"):
        wanted.append((PRODUCTION, pk, day))
    if not wanted:
        return 0
    existing = set(
        Notification.objects.filter(
            kind__in=KINDS, content_target_id__in={pk for _, pk, _ in wanted}
        ).values_list("kind", "content_target_id", "reference_date")
    )
    due = [
        Notification(kind=kind, content_target_id=pk, reference_date=day)
        for kind, pk, day in wanted
        if (kind, pk, day) not in existing
    ]
    Notification.objects.bulk_create(due, ignore_conflicts=True)
    return len(due)


def describe(notification):
    """What the bell needs to word and link a content row, or None if the record is gone."""
    pk = notification.content_target_id
    if notification.kind == PRODUCTION:
        piece = Piece.objects.filter(pk=pk).first()
        if piece is None:
            return None
        return {
            "target": "piece",
            "id": piece.pk,
            "title": piece.title,
            "project": piece.project_id,
            "piece": piece.pk,
        }
    variant = PlatformVariant.objects.select_related("piece", "account").filter(pk=pk).first()
    if variant is None:
        return None
    return {
        "target": "variant",
        "id": variant.pk,
        "title": variant.piece.title,
        "project": variant.piece.project_id,
        "piece": variant.piece_id,
        "platform": variant.account.platform,
        "handle": variant.account.handle,
        "scheduled_at": variant.scheduled_at.isoformat() if variant.scheduled_at else None,
    }
