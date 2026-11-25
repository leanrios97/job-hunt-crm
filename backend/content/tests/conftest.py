import pytest
from django.apps import apps

# Until `content` is registered in config.settings, its tests only run with
# --ds=content.tests.settings. Under the default settings they are skipped at collection
# so the rest of the suite is unaffected.
collect_ignore_glob = [] if apps.is_installed("content") else ["test_*.py"]


@pytest.fixture
def project(db):
    from content.models import ContentProject

    return ContentProject.objects.create(name="Automation niche")


@pytest.fixture
def account(project):
    from content.models import Account

    return Account.objects.create(project=project, platform="instagram", handle="@auto")


@pytest.fixture
def piece(project):
    from content.models import Piece

    return Piece.objects.create(project=project, title="Reel: automate invoices")
