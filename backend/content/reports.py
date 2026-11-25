"""Read-only reports: roadmap, topic summary and CSV export of published content."""

import csv
import datetime
import io

from django.utils import timezone

from . import clock, repositories
from .models import Piece, PlatformVariant

METRIC_FIELDS = ["views", "likes", "comments", "saves", "shares", "clicks"]

CSV_HEADERS = [
    "Proyecto", "Pieza", "Tema", "Formato", "Plataforma", "Cuenta", "URL", "Fecha de publicación",
    "Descripción", "Idioma", "Fecha de métricas", "Vistas", "Me gusta", "Comentarios",
    "Guardados", "Compartidos", "Clics",
]

FORMAT_LABELS = {Piece.Format.REEL: "Reel", Piece.Format.PHOTO: "Foto"}

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


# --- Roadmap ---


def week_bounds(day):
    """Monday and Sunday of the week containing `day`."""
    start = day - datetime.timedelta(days=day.weekday())
    return start, start + datetime.timedelta(days=6)


class InvalidWeek(ValueError):
    """A `week` parameter that is not a date, or whose week falls outside the calendar."""


def parse_week(raw):
    """The date of an ISO `YYYY-MM-DD` string, checked so build_roadmap can compute its week."""
    try:
        day = datetime.date.fromisoformat(raw)
    except ValueError:
        raise InvalidWeek("Must be a date in YYYY-MM-DD format.") from None
    try:
        _, week_end = week_bounds(day)
        week_end + datetime.timedelta(days=1)
    except OverflowError:
        raise InvalidWeek("Week out of range.") from None
    return day


def _local_midnight(day):
    return timezone.make_aware(datetime.datetime.combine(day, datetime.time.min))


def _isoformat_or_none(value):
    return value.isoformat() if value is not None else None


def _piece_item(piece, today):
    date = piece.production_date
    return {
        "kind": "piece",
        "id": piece.id,
        "title": piece.title,
        "project": piece.project_id,
        "project_name": piece.project.name,
        "topic": piece.topic_id,
        "format": piece.format,
        "production_date": _isoformat_or_none(date),
        "overdue": date is not None and date < today,
    }


def _variant_item(variant, now):
    overdue = (
        variant.status == PlatformVariant.Status.SCHEDULED
        and variant.scheduled_at is not None
        and variant.scheduled_at < now
    )
    return {
        "kind": "variant",
        "id": variant.id,
        "piece": variant.piece_id,
        "piece_title": variant.piece.title,
        "project": variant.piece.project_id,
        "project_name": variant.piece.project.name,
        "platform": variant.account.platform,
        "handle": variant.account.handle,
        "status": variant.status,
        "scheduled_at": _isoformat_or_none(variant.scheduled_at),
        "published_at": _isoformat_or_none(variant.published_at),
        "overdue": overdue,
    }


def build_roadmap(week_day=None, project_id=None):
    """The content board of a week, one bucket per real state.

    - to_produce: pieces not produced yet, planned for the week, overdue (any week) or undated.
    - drafts: every draft publication; drafts have no date, so the week does not apply.
    - scheduled: publications scheduled within the week, plus overdue ones (any week).
    - published: publications published within the week.

    Every item carries `overdue`: a piece whose production date is before today, or a
    scheduled publication whose time has passed. Overdue items show in every week.
    """
    now = clock.now()
    today = clock.today()
    week_start, week_end = week_bounds(week_day or today)
    range_start = _local_midnight(week_start)
    range_end = _local_midnight(week_end + datetime.timedelta(days=1))

    to_produce, drafts, scheduled, published = repositories.roadmap_rows(
        project_id=project_id, week_start=week_start, week_end=week_end,
        range_start=range_start, range_end=range_end, today=today, now=now,
    )

    return {
        "week_start": week_start.isoformat(),
        "week_end": week_end.isoformat(),
        "to_produce": [_piece_item(p, today) for p in to_produce],
        "drafts": [_variant_item(v, now) for v in drafts],
        "scheduled": [_variant_item(v, now) for v in scheduled],
        "published": [_variant_item(v, now) for v in published],
    }


# --- Published variants with latest metrics (shared by summary and export) ---


def _published_variants(project_id=None):
    return repositories.published_variants(project_id, wide=True)


def _latest_snapshot(variant):
    metrics = list(variant.metrics.all())  # newest first
    return metrics[0] if metrics else None


# --- Topic summary ---


def build_topic_summary(project):
    rows = {}

    def row_for(topic_id, name):
        return rows.setdefault(
            topic_id,
            {
                "topic": topic_id,
                "name": name,
                "pieces_count": 0,
                "published_variants_count": 0,
                "last_published_at": None,
                "metrics": dict.fromkeys(METRIC_FIELDS, 0),
                "average_views_per_published_variant": None,
                "by_format": {
                    fmt.value: {
                        "published_variants": 0,
                        "average_views_per_published_variant": None,
                    }
                    for fmt in Piece.Format
                },
                "_format_views": dict.fromkeys(Piece.Format.values, 0),
            },
        )

    for topic in repositories.topics_of(project):
        row_for(topic.id, topic.name)
    for piece in repositories.pieces_of(project):
        row = row_for(piece.topic_id, None)
        row["pieces_count"] += 1

    for variant in _published_variants(project.id):
        row = row_for(variant.piece.topic_id, None)
        row["published_variants_count"] += 1
        published_at = variant.published_at
        if row["last_published_at"] is None or published_at > row["last_published_at"]:
            row["last_published_at"] = published_at
        fmt = variant.piece.format
        row["by_format"][fmt]["published_variants"] += 1
        snapshot = _latest_snapshot(variant)
        if snapshot is not None:
            for field in METRIC_FIELDS:
                row["metrics"][field] += getattr(snapshot, field)
            row["_format_views"][fmt] += snapshot.views

    result = list(rows.values())
    for row in result:
        format_views = row.pop("_format_views")
        for fmt, stats in row["by_format"].items():
            if stats["published_variants"]:
                stats["average_views_per_published_variant"] = (
                    format_views[fmt] / stats["published_variants"]
                )
        count = row["published_variants_count"]
        if count:
            row["average_views_per_published_variant"] = row["metrics"]["views"] / count
        if row["last_published_at"] is not None:
            row["last_published_at"] = row["last_published_at"].isoformat()
    return result


# --- CSV export ---


def neutralize(value):
    """Prefix a single quote to cells a spreadsheet could interpret as a formula."""
    text = "" if value is None else str(value)
    return "'" + text if text.startswith(_FORMULA_PREFIXES) else text


def build_csv(project_id=None):
    buffer = io.StringIO()
    buffer.write("﻿")
    writer = csv.writer(buffer)
    writer.writerow(CSV_HEADERS)
    for variant in _published_variants(project_id):
        piece = variant.piece
        snapshot = _latest_snapshot(variant)
        published = timezone.localtime(variant.published_at).strftime("%Y-%m-%d %H:%M")
        if snapshot is None:
            metric_cells = [""] * 7
        else:
            metric_cells = [snapshot.date.isoformat()] + [
                getattr(snapshot, field) for field in METRIC_FIELDS
            ]
        writer.writerow(
            [
                neutralize(piece.project.name),
                neutralize(piece.title),
                neutralize(piece.topic.name if piece.topic else ""),
                FORMAT_LABELS.get(piece.format, piece.format),
                neutralize(variant.account.platform),
                neutralize(variant.account.handle),
                neutralize(variant.url),
                published,
                neutralize(variant.caption),
                neutralize(piece.language),
                *metric_cells,
            ]
        )
    return buffer.getvalue()
