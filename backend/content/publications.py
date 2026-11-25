"""Atomic creation of a publication: a piece (new or existing), one platform variant and an
optional first metric snapshot, all or nothing. Shared by the REST view and the assistant."""

from django.db import transaction

from . import repositories
from .serializers import (
    MetricSnapshotSerializer,
    PieceSerializer,
    PlatformVariantSerializer,
    PublicationSerializer,
)


class PublicationInvalid(Exception):
    """Raised inside the atomic block so every write so far is rolled back."""

    def __init__(self, errors):
        super().__init__(errors)
        self.errors = errors


def _validated(serializer, key):
    if not serializer.is_valid():
        raise PublicationInvalid({key: serializer.errors})
    return serializer


def _publication_piece(data, project):
    raw = data["piece"]
    if isinstance(raw, dict):
        payload = {**raw, "project": project.id}
        for key in ("production_date", "production_done"):
            if key in data:
                payload[key] = data[key]
        return _validated(PieceSerializer(data=payload), "piece").save()
    piece = repositories.find_piece(raw)
    if piece is None or piece.project_id != project.id:
        raise PublicationInvalid({"piece": "The piece must exist and belong to the project."})
    plan = {key: data[key] for key in ("production_date", "production_done") if key in data}
    if plan:
        repositories.update_piece_plan(piece, plan)
    return piece


def create_publication(raw):
    """Validate `raw` (the body of POST /publications/) and create everything in one
    transaction. Returns (piece, variant, metrics or None); raises PublicationInvalid with an
    errors dict (nothing is created)."""
    head = PublicationSerializer(data=raw)
    if not head.is_valid():
        raise PublicationInvalid(head.errors)
    data = head.validated_data
    project = data["project"]
    with transaction.atomic():
        piece = _publication_piece(data, project)
        variant = _validated(
            PlatformVariantSerializer(
                data={
                    "piece": piece.id,
                    "account": data["account"].id,
                    "status": data["status"],
                    "scheduled_at": data.get("scheduled_at"),
                    "published_at": data.get("published_at"),
                    "url": data.get("url", ""),
                    "caption": data.get("caption", ""),
                }
            ),
            "variant",
        ).save()
        metrics = None
        if "metrics" in data:
            metric_data = {**data["metrics"]}
            metric_data.setdefault("date", variant.published_at.date().isoformat())
            metric_data["variant"] = variant.id
            metrics = _validated(MetricSnapshotSerializer(data=metric_data), "metrics").save()
    return piece, variant, metrics
