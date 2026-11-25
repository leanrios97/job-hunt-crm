"""Persistence of the content app: every ORM query of views, services and reports lives here."""

from django.db import transaction
from django.db.models import F, Prefetch, Q

from .models import Account, ContentProject, Idea, MetricSnapshot, Piece, PlatformVariant, Topic

# --- Querysets backing the CRUD viewsets ---


def project_queryset():
    return ContentProject.objects.all()


def account_queryset():
    return Account.objects.select_related("project")


def topic_queryset():
    return Topic.objects.all()


def idea_queryset():
    return Idea.objects.all()


def piece_queryset():
    return Piece.objects.all()


def variant_queryset():
    return PlatformVariant.objects.select_related("piece", "account")


def metric_queryset():
    return MetricSnapshot.objects.all()


# --- Lookups ---


def find_project(pk):
    return ContentProject.objects.filter(pk=pk).first()


def find_piece(pk):
    return Piece.objects.filter(pk=pk).first()


def topics_of(project):
    return Topic.objects.filter(project=project)


def pieces_of(project):
    return Piece.objects.filter(project=project)


# --- Published variants with their metrics, newest snapshot first ---


def published_variants(project_id=None, *, wide=False):
    """Published variants by publication date. `wide` also loads the piece's project and topic."""
    related = ("piece__project", "piece__topic", "account") if wide else ("piece", "account")
    qs = (
        PlatformVariant.objects.filter(status=PlatformVariant.Status.PUBLISHED)
        .select_related(*related)
        .prefetch_related(Prefetch("metrics", queryset=MetricSnapshot.objects.order_by("-date", "-id")))
        .order_by("published_at", "id")
    )
    if project_id is not None:
        qs = qs.filter(piece__project_id=project_id)
    return qs


def published_variants_of_project(project):
    return published_variants(project.id)


# --- Roadmap board ---


def roadmap_rows(*, project_id, week_start, week_end, range_start, range_end, today, now):
    """(to_produce, drafts, scheduled, published) querysets of the weekly board."""
    pieces = Piece.objects.select_related("project").filter(production_done=False)
    variants = PlatformVariant.objects.select_related("piece__project", "account")
    if project_id is not None:
        pieces = pieces.filter(project_id=project_id)
        variants = variants.filter(piece__project_id=project_id)
    Status = PlatformVariant.Status

    to_produce = pieces.filter(
        Q(production_date__gte=week_start, production_date__lte=week_end)
        | Q(production_date__lt=today)
        | Q(production_date__isnull=True)
    ).order_by(F("production_date").asc(nulls_last=True), "id")
    drafts = variants.filter(status=Status.DRAFT).order_by("id")
    scheduled = variants.filter(
        Q(scheduled_at__gte=range_start, scheduled_at__lt=range_end) | Q(scheduled_at__lt=now),
        status=Status.SCHEDULED,
    ).order_by("scheduled_at", "id")
    published = variants.filter(
        status=Status.PUBLISHED, published_at__gte=range_start, published_at__lt=range_end
    ).order_by("published_at", "id")
    return to_produce, drafts, scheduled, published


# --- Writes ---


def convert_idea_to_piece(idea_pk):
    """Create a piece from the idea and mark the idea converted, under a row lock.

    Returns (piece, None) or (None, the idea's blocking status) when it cannot be converted.
    """
    with transaction.atomic():
        idea = Idea.objects.select_for_update().get(pk=idea_pk)
        if idea.status in (Idea.Status.CONVERTED, Idea.Status.DISCARDED):
            return None, idea.status
        piece = Piece.objects.create(
            project=idea.project,
            title=idea.title,
            description=idea.description,
            topic=idea.topic,
        )
        idea.status = Idea.Status.CONVERTED
        idea.converted_piece = piece
        idea.save(update_fields=["status", "converted_piece", "updated_at"])
        return piece, None


def update_piece_plan(piece, plan):
    """Set the planning fields (`plan` is {field: value}) on an existing piece."""
    for key, value in plan.items():
        setattr(piece, key, value)
    piece.save(update_fields=[*plan, "updated_at"])
    return piece
