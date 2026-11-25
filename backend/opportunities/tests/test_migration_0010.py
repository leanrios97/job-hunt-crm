"""Migration 0010 (dismiss_category, dismissed_at), run for real with the MigrationExecutor from 0009
over seeded rows, and back. The backfill maps the known reason codes exactly and free text through a
small deterministic keyword table; anything else becomes "other"."""

from importlib import import_module

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

FROM = [("opportunities", "0009_search_rules")]
TO = [("opportunities", "0010_dismiss_category")]

migration = import_module("opportunities.migrations.0010_dismiss_category")


@pytest.mark.parametrize(
    ("reason", "category"),
    [
        ("english_required", "english"),
        ("blocked_phrase", "other"),
        ("blocked_company", "other"),
        ("not_hiring", "not_hiring"),
        ("no_hiring_signal", "not_hiring"),
        ("filtered_after_analysis", "low_match"),
        ("requiere ingles", "english"),
        ("pide INGLÉS, seguro es conversacional", "english"),
        ("Fluent English", "english"),
        ("ubicacion mexico", "location"),
        ("solo México", "location"),
        ("Ubicación: Chile", "location"),
        ("otro país", "location"),
        ("wrong location", "location"),
        ("Es solo para chile", "location"),
        ("Es de Estado unidos", "location"),
        ("es para United States", "location"),
        ("Es solamente para colombia", "location"),
        ("Solo Residentes en México", "location"),
        ("US only", "location"),
        ("Seniority muy alto", "seniority"),
        ("no quiero dar soporte.", "other"),
        ("busca usabilidad", "other"),
        ("muy senior para mí", "seniority"),
        ("buscan Junior", "seniority"),
        ("SSR", "seniority"),
        ("es presencial", "work_mode"),
        ("Híbrido 3 días", "work_mode"),
        ("onsite only", "work_mode"),
        ("salario bajo", "salary"),
        ("low salary", "salary"),
        ("No se ha encontrado la publicación\nLa publicación se ha retirado o eliminado.", "removed"),
        ("aviso retirado", "removed"),
        ("ya no me interesa", "other"),
        ("", "other"),
        ("   ", "other"),
    ],
)
def test_classify_maps_codes_exactly_and_free_text_by_keyword(reason, category):
    assert migration.classify(reason) == category


def test_classify_does_not_read_ssr_inside_other_words():
    # "ssr" only as a whole word: "classroom" or "assrt" must not become seniority.
    assert migration.classify("classroom setup") == "other"


def test_it_follows_0009_and_imports_no_app_code():
    assert migration.Migration.dependencies == FROM
    source = open(migration.__file__, encoding="utf-8").read()
    assert "from opportunities" not in source and "from .." not in source


pytestmark_db = pytest.mark.django_db(transaction=True, serialized_rollback=True)


def migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


@pytest.fixture
def at_0009():
    apps = migrate(FROM)
    yield apps
    migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())


def seed(apps, external_id, **fields):
    return apps.get_model("opportunities", "Opportunity").objects.create(
        source="getonboard", external_id=external_id, url=f"https://x.example/{external_id}", title="t", **fields
    )


@pytestmark_db
def test_the_backfill_categorizes_every_dismissed_row_and_only_those(at_0009):
    apps = at_0009
    seed(apps, "a", status="dismissed", dismiss_reason="english_required")
    seed(apps, "b", status="dismissed", dismiss_reason="filtered_after_analysis")
    seed(apps, "c", status="dismissed", dismiss_reason="solo mexico")
    seed(apps, "d", status="dismissed", dismiss_reason="")
    seed(apps, "e", status="new")
    seed(apps, "f", status="saved", dismiss_reason="leftover text")
    apps = migrate(TO)
    Opportunity = apps.get_model("opportunities", "Opportunity")
    rows = {o.external_id: o for o in Opportunity.objects.all()}
    assert {k: o.dismiss_category for k, o in rows.items()} == {
        "a": "english", "b": "low_match", "c": "location", "d": "other", "e": "", "f": "",
    }
    # The free-text reasons are kept as they were: the category is added next to them.
    assert rows["c"].dismiss_reason == "solo mexico"
    # The dismissal time is approximated by the last change of the dismissed row.
    assert rows["a"].dismissed_at == rows["a"].updated_at and rows["e"].dismissed_at is None


@pytestmark_db
def test_the_backfill_is_idempotent_and_keeps_a_category_already_set(at_0009):
    seed(at_0009, "a", status="dismissed", dismiss_reason="english_required")
    apps = migrate(TO)
    Opportunity = apps.get_model("opportunities", "Opportunity")
    Opportunity.objects.filter(external_id="a").update(dismiss_category="salary")
    migration.backfill(apps, None)
    assert Opportunity.objects.get(external_id="a").dismiss_category == "salary"


@pytestmark_db
def test_it_migrates_back(at_0009):
    seed(at_0009, "a", status="dismissed", dismiss_reason="english_required")
    migrate(TO)
    apps = migrate(FROM)
    Opportunity = apps.get_model("opportunities", "Opportunity")
    assert Opportunity.objects.get(external_id="a").dismiss_reason == "english_required"
    with connection.cursor() as cursor:
        names = {c.name for c in connection.introspection.get_table_description(cursor, "opportunities_opportunity")}
    assert "dismiss_category" not in names and "dismissed_at" not in names
