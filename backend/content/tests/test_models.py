import datetime

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from content.models import Account, ContentProject, MetricSnapshot, Piece, PlatformVariant

pytestmark = pytest.mark.django_db


def test_project_name_is_unique():
    ContentProject.objects.create(name="A")
    with pytest.raises(IntegrityError), transaction.atomic():
        ContentProject.objects.create(name="A")


def test_account_unique_per_project_platform_handle(project):
    Account.objects.create(project=project, platform="instagram", handle="@x")
    with pytest.raises(IntegrityError), transaction.atomic():
        Account.objects.create(project=project, platform="instagram", handle="@x")
    other = ContentProject.objects.create(name="B")
    Account.objects.create(project=other, platform="instagram", handle="@x")


def test_piece_defaults_to_spanish(project):
    assert Piece.objects.create(project=project, title="T").language == "es"


def test_variant_unique_per_piece_and_account(piece, account):
    PlatformVariant.objects.create(piece=piece, account=account)
    with pytest.raises(IntegrityError), transaction.atomic():
        PlatformVariant.objects.create(piece=piece, account=account)


def test_variant_defaults_to_draft(piece, account):
    assert PlatformVariant.objects.create(piece=piece, account=account).status == "draft"


def test_variant_clean_rejects_account_from_other_project(piece):
    other = ContentProject.objects.create(name="B")
    foreign = Account.objects.create(project=other, platform="tiktok", handle="@y")
    with pytest.raises(ValidationError) as exc:
        PlatformVariant(piece=piece, account=foreign).full_clean()
    assert "account" in exc.value.message_dict


def test_variant_clean_published_requires_published_at(piece, account):
    with pytest.raises(ValidationError) as exc:
        PlatformVariant(piece=piece, account=account, status="published").full_clean()
    assert "published_at" in exc.value.message_dict


def test_variant_clean_scheduled_requires_scheduled_at(piece, account):
    with pytest.raises(ValidationError) as exc:
        PlatformVariant(piece=piece, account=account, status="scheduled").full_clean()
    assert "scheduled_at" in exc.value.message_dict


def test_variant_clean_accepts_valid_published(piece, account):
    from django.utils import timezone

    PlatformVariant(
        piece=piece, account=account, status="published", published_at=timezone.now()
    ).full_clean()


def test_metric_unique_per_variant_and_date(piece, account):
    variant = PlatformVariant.objects.create(piece=piece, account=account)
    day = datetime.date(2026, 1, 1)
    MetricSnapshot.objects.create(variant=variant, date=day, views=10)
    with pytest.raises(IntegrityError), transaction.atomic():
        MetricSnapshot.objects.create(variant=variant, date=day)


def test_metric_counters_default_to_zero_and_reject_negative(piece, account):
    variant = PlatformVariant.objects.create(piece=piece, account=account)
    snap = MetricSnapshot.objects.create(variant=variant, date=datetime.date(2026, 1, 1))
    assert (snap.views, snap.likes, snap.comments, snap.saves, snap.shares, snap.clicks) == (0,) * 6
    with pytest.raises(IntegrityError), transaction.atomic():
        MetricSnapshot.objects.create(variant=variant, date=datetime.date(2026, 1, 2), views=-1)


def test_deleting_project_cascades(piece, account):
    variant = PlatformVariant.objects.create(piece=piece, account=account)
    MetricSnapshot.objects.create(variant=variant, date=datetime.date(2026, 1, 1))
    piece.project.delete()
    assert not Account.objects.exists()
    assert not Piece.objects.exists()
    assert not PlatformVariant.objects.exists()
    assert not MetricSnapshot.objects.exists()
