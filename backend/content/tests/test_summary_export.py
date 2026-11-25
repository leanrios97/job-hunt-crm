import csv
import datetime
import io

import pytest

from content.models import (
    Account,
    ContentProject,
    MetricSnapshot,
    Piece,
    PlatformVariant,
    Topic,
)

pytestmark = pytest.mark.django_db

BASE = "/api/content"
UTC = datetime.timezone.utc

HEADERS = [
    "Proyecto", "Pieza", "Tema", "Formato", "Plataforma", "Cuenta", "URL", "Fecha de publicación",
    "Descripción", "Idioma", "Fecha de métricas", "Vistas", "Me gusta", "Comentarios",
    "Guardados", "Compartidos", "Clics",
]


def publish(piece, account, when=datetime.datetime(2026, 1, 1, 10, 0, tzinfo=UTC), **extra):
    return PlatformVariant.objects.create(
        piece=piece, account=account, status="published", published_at=when, **extra
    )


def snap(variant, day, **counters):
    return MetricSnapshot.objects.create(
        variant=variant, date=datetime.date(2026, 1, day), **counters
    )


# --- Topic summary ---


@pytest.fixture
def covered(project, account):
    """Topic A: two pieces (one published twice w/ metrics). Plus an untopiced published piece."""
    topic_a = Topic.objects.create(project=project, name="A")
    Topic.objects.create(project=project, name="Empty")
    p1 = Piece.objects.create(project=project, title="P1", topic=topic_a)
    Piece.objects.create(project=project, title="P2 unpublished", topic=topic_a)
    tiktok = Account.objects.create(project=project, platform="tiktok", handle="@t")
    v1 = publish(p1, account, datetime.datetime(2026, 1, 1, 10, 0, tzinfo=UTC))
    v2 = publish(p1, tiktok, datetime.datetime(2026, 1, 5, 10, 0, tzinfo=UTC))
    snap(v1, 2, views=10, likes=1)  # superseded by the later snapshot
    snap(v1, 9, views=100, likes=10, comments=2, saves=3, shares=4, clicks=5)
    snap(v2, 6, views=50, likes=5, comments=1, saves=1, shares=1, clicks=1)
    loose = Piece.objects.create(project=project, title="Loose")
    youtube = Account.objects.create(project=project, platform="youtube", handle="@y")
    v3 = publish(loose, youtube)
    snap(v3, 3, views=7)
    return topic_a


def test_summary_per_topic_with_latest_snapshot_totals(api, project, covered):
    res = api.get(f"{BASE}/projects/{project.id}/topics/summary/")
    assert res.status_code == 200
    by_name = {row["name"]: row for row in res.data}
    a = by_name["A"]
    assert a["topic"] == covered.id
    assert a["pieces_count"] == 2 and a["published_variants_count"] == 2
    assert a["last_published_at"].startswith("2026-01-05")
    assert a["metrics"] == {
        "views": 150, "likes": 15, "comments": 3, "saves": 4, "shares": 5, "clicks": 6,
    }
    assert a["average_views_per_published_variant"] == 75.0


def test_summary_by_format_counts_and_averages(api, project, account):
    topic = Topic.objects.create(project=project, name="T")
    reel = Piece.objects.create(project=project, title="R", topic=topic, format="reel")
    photo = Piece.objects.create(project=project, title="P", topic=topic, format="photo")
    tiktok = Account.objects.create(project=project, platform="tiktok", handle="@t")
    snap(publish(reel, account), 2, views=100)
    snap(publish(reel, tiktok), 2, views=50)
    snap(publish(photo, account), 2, views=10)
    row = api.get(f"{BASE}/projects/{project.id}/topics/summary/").data[0]
    assert row["by_format"] == {
        "reel": {"published_variants": 2, "average_views_per_published_variant": 75.0},
        "photo": {"published_variants": 1, "average_views_per_published_variant": 10.0},
    }
    assert row["published_variants_count"] == 3  # existing fields unchanged


def test_summary_by_format_is_null_average_when_none_published(api, project, piece):
    row = api.get(f"{BASE}/projects/{project.id}/topics/summary/").data[0]
    assert row["by_format"] == {
        "reel": {"published_variants": 0, "average_views_per_published_variant": None},
        "photo": {"published_variants": 0, "average_views_per_published_variant": None},
    }


def test_summary_includes_empty_topics_and_untopiced_entry(api, project, covered):
    res = api.get(f"{BASE}/projects/{project.id}/topics/summary/")
    by_name = {row["name"]: row for row in res.data}
    empty = by_name["Empty"]
    assert empty["pieces_count"] == 0 and empty["published_variants_count"] == 0
    assert empty["last_published_at"] is None
    assert empty["average_views_per_published_variant"] is None
    assert empty["metrics"]["views"] == 0
    untopiced = [row for row in res.data if row["topic"] is None]
    assert len(untopiced) == 1
    assert untopiced[0]["pieces_count"] == 1 and untopiced[0]["metrics"]["views"] == 7


def test_summary_published_variant_without_snapshots_counts_zero(api, project, piece, account):
    publish(piece, account)
    res = api.get(f"{BASE}/projects/{project.id}/topics/summary/")
    row = res.data[0]
    assert row["topic"] is None and row["published_variants_count"] == 1
    assert row["metrics"]["views"] == 0 and row["average_views_per_published_variant"] == 0.0


def test_summary_ignores_other_projects_and_unpublished(api, project, piece, account):
    PlatformVariant.objects.create(piece=piece, account=account)  # draft
    other = ContentProject.objects.create(name="Other")
    Piece.objects.create(project=other, title="X")
    res = api.get(f"{BASE}/projects/{project.id}/topics/summary/")
    assert len(res.data) == 1 and res.data[0]["published_variants_count"] == 0
    assert res.data[0]["pieces_count"] == 1


def test_summary_empty_project_has_no_entries_and_unknown_is_404(api, project):
    assert api.get(f"{BASE}/projects/{project.id}/topics/summary/").data == []
    assert api.get(f"{BASE}/projects/9999/topics/summary/").status_code == 404


# --- CSV export ---


def parse(response):
    text = response.content.decode("utf-8")
    assert text.startswith("﻿")
    return list(csv.reader(io.StringIO(text[1:])))


def test_export_headers_and_response_metadata(api, project):
    res = api.get(f"{BASE}/projects/{project.id}/export.csv")
    assert res.status_code == 200
    assert res["Content-Type"].startswith("text/csv") and "utf-8" in res["Content-Type"]
    assert res["Content-Disposition"].startswith("attachment; filename=")
    assert parse(res) == [HEADERS]


def test_export_row_content_with_latest_metrics(api, project, account):
    topic = Topic.objects.create(project=project, name="Invoices")
    piece = Piece.objects.create(project=project, title="Reel", topic=topic, language="es")
    v = publish(piece, account, url="https://example.com/p", caption="Hello, \"world\"")
    snap(v, 2, views=1)
    snap(v, 9, views=100, likes=10, comments=2, saves=3, shares=4, clicks=5)
    rows = parse(api.get(f"{BASE}/projects/{project.id}/export.csv"))
    assert len(rows) == 2
    row = dict(zip(rows[0], rows[1]))
    assert row["Proyecto"] == project.name and row["Pieza"] == "Reel" and row["Tema"] == "Invoices"
    # Handles start with "@", so the injection guard prefixes them (per the spec).
    assert row["Formato"] == "Reel"
    assert row["Plataforma"] == "instagram" and row["Cuenta"] == "'@auto"
    assert row["URL"] == "https://example.com/p"
    assert row["Descripción"] == 'Hello, "world"' and row["Idioma"] == "es"
    assert row["Fecha de métricas"] == "2026-01-09"
    assert [row[k] for k in HEADERS[11:]] == ["100", "10", "2", "3", "4", "5"]
    assert row["Fecha de publicación"].startswith("2026-01-01")


def test_export_format_column_is_spanish_label_right_after_topic(api, project, account):
    photo = Piece.objects.create(project=project, title="Pic", format="photo")
    publish(photo, account)
    rows = parse(api.get(f"{BASE}/projects/{project.id}/export.csv"))
    assert rows[0][2:4] == ["Tema", "Formato"]
    assert rows[1][3] == "Foto"


def test_export_without_snapshot_has_empty_metric_cells(api, project, piece, account):
    publish(piece, account)
    row = parse(api.get(f"{BASE}/projects/{project.id}/export.csv"))[1]
    assert row[10:] == [""] * 7
    assert row[2] == ""  # no topic


def test_export_only_published_variants(api, project, piece, account):
    publish(piece, account)
    p2 = Piece.objects.create(project=project, title="Draft piece")
    PlatformVariant.objects.create(piece=p2, account=account)
    p3 = Piece.objects.create(project=project, title="Scheduled piece")
    PlatformVariant.objects.create(
        piece=p3, account=account, status="scheduled",
        scheduled_at=datetime.datetime(2026, 5, 1, tzinfo=UTC),
    )
    rows = parse(api.get(f"{BASE}/projects/{project.id}/export.csv"))
    assert [r[1] for r in rows[1:]] == [piece.title]


@pytest.mark.parametrize("prefix", ["=", "+", "-", "@", "\t", "\r"])
def test_export_neutralizes_formula_injection(api, project, account, prefix):
    piece = Piece.objects.create(project=project, title=f"{prefix}cmd|' /C calc'!A0")
    publish(piece, account, caption=f"{prefix}SUM(1+1)")
    row = parse(api.get(f"{BASE}/projects/{project.id}/export.csv"))[1]
    assert row[1].startswith("'" + prefix)
    assert row[8].startswith("'" + prefix)


def test_export_does_not_alter_safe_text(api, project, account):
    piece = Piece.objects.create(project=project, title="Normal title")
    publish(piece, account)
    assert parse(api.get(f"{BASE}/projects/{project.id}/export.csv"))[1][1] == "Normal title"


def test_export_project_scoped_vs_global_with_filter(api, project, piece, account):
    publish(piece, account)
    other = ContentProject.objects.create(name="Other")
    other_account = Account.objects.create(project=other, platform="tiktok", handle="@o")
    other_piece = Piece.objects.create(project=other, title="Other piece")
    publish(other_piece, other_account)

    scoped = parse(api.get(f"{BASE}/projects/{project.id}/export.csv"))
    assert [r[0] for r in scoped[1:]] == [project.name]
    everything = parse(api.get(f"{BASE}/export.csv"))
    assert {r[0] for r in everything[1:]} == {project.name, "Other"}
    filtered = parse(api.get(f"{BASE}/export.csv", {"project": other.id}))
    assert [r[0] for r in filtered[1:]] == ["Other"]


def test_export_unknown_project_404_and_bad_filter_400(api, db):
    assert api.get(f"{BASE}/projects/9999/export.csv").status_code == 404
    assert api.get(f"{BASE}/export.csv", {"project": "x"}).status_code == 400
