"""/api/usage/: summary, price table, manual versions and refresh."""

import datetime as dt
from decimal import Decimal

import pytest
from django.utils import timezone

from assistant.models import Conversation
from usage import periods, prices
from usage.models import ModelPrice, UsageRecord

pytestmark = pytest.mark.django_db

MODEL = "test-model"


def local(day, hour=12):
    return timezone.make_aware(dt.datetime.combine(day, dt.time(hour)))


@pytest.fixture
def test_price():
    return ModelPrice.objects.create(
        model=MODEL,
        effective_from=timezone.make_aware(dt.datetime(2025, 1, 1)),
        input_per_mtok=Decimal("1"),
        output_per_mtok=Decimal("10"),
        cache_write_5m_per_mtok=Decimal("2"),
        cache_write_1h_per_mtok=Decimal("4"),
        cache_read_per_mtok=Decimal("0.5"),
        source=ModelPrice.Source.SEED,
    )


def record(at, model=MODEL, thread_id="", **tokens):
    return UsageRecord.objects.create(created_at=at, model=model, thread_id=thread_id, **tokens)


# --- Periods ----------------------------------------------------------------

TODAY = dt.date(2026, 11, 3)


@pytest.mark.parametrize(
    ("period", "expected"),
    [
        ("today", (TODAY, TODAY)),
        ("7d", (dt.date(2026, 10, 28), TODAY)),
        ("30d", (dt.date(2026, 10, 5), TODAY)),
        ("month", (dt.date(2026, 11, 1), TODAY)),
    ],
)
def test_period_ranges(period, expected):
    assert periods.period_range(period, TODAY) == expected


def test_custom_period_checks_its_dates():
    assert periods.period_range("custom", TODAY, dt.date(2026, 1, 1), dt.date(2026, 1, 31)) == (
        dt.date(2026, 1, 1), dt.date(2026, 1, 31),
    )
    for start, end in [(None, TODAY), (TODAY, dt.date(2026, 1, 1)), (dt.date(2024, 1, 1), TODAY)]:
        with pytest.raises(periods.PeriodError):
            periods.period_range("custom", TODAY, start, end)
    with pytest.raises(periods.PeriodError):
        periods.period_range("year", TODAY)


# --- Summary ----------------------------------------------------------------


def test_summary_totals_by_model_by_day_and_conversation(api, test_price, today):
    conversation = Conversation.objects.create(thread_id="t1", title="Prep for Acme")
    record(local(today), thread_id="t1", input_tokens=1_000_000, output_tokens=100_000)
    record(local(today), thread_id="t2", cache_read_input_tokens=1_000_000, cache_creation_5m_input_tokens=1_000_000)
    record(local(today - dt.timedelta(days=1)), model="mystery-model", output_tokens=5)
    record(local(today - dt.timedelta(days=40)), input_tokens=1_000_000)  # outside 30d

    data = api.get("/api/usage/summary/", {"period": "30d"}).json()
    totals = data["totals"]
    assert totals["calls"] == 3
    assert totals["cost_usd"] == pytest.approx(2.0 + 2.5)
    assert totals["input_tokens"] == 1_000_000 and totals["cache_creation_input_tokens"] == 1_000_000
    assert totals["cache_hit_share"] == pytest.approx(1 / 3, abs=1e-4)
    assert [m["model"] for m in data["by_model"]] == [MODEL, "mystery-model"]
    assert data["unpriced_models"] == ["mystery-model"]
    assert len(data["by_day"]) == 30
    assert data["by_day"][-1] == {**data["by_day"][-1], "date": today.isoformat(), "calls": 2}
    assert data["by_day"][-1]["cost_usd"] == pytest.approx(4.5)
    top = data["top_conversations"]
    assert [(c["thread_id"], c["conversation_id"], c["title"]) for c in top] == [
        ("t2", None, None), ("t1", conversation.id, "Prep for Acme"),
    ]


def test_cost_uses_the_price_in_effect_when_the_call_was_made(api, test_price, today):
    ModelPrice.objects.create(
        model=MODEL,
        effective_from=local(today, 0),
        input_per_mtok=Decimal("3"),
        output_per_mtok=Decimal("10"),
        cache_write_5m_per_mtok=Decimal("2"),
        cache_write_1h_per_mtok=Decimal("4"),
        cache_read_per_mtok=Decimal("0.5"),
    )
    record(local(today - dt.timedelta(days=1)), input_tokens=1_000_000)
    record(local(today), input_tokens=1_000_000)
    days = api.get("/api/usage/summary/", {"period": "7d"}).json()["by_day"]
    assert [d["cost_usd"] for d in days[-2:]] == [1.0, 3.0]


def test_empty_summary(api):
    data = api.get("/api/usage/summary/", {"period": "today"}).json()
    assert data["totals"]["calls"] == 0 and data["totals"]["cost_usd"] == 0
    assert data["totals"]["cache_hit_share"] == 0
    assert data["by_model"] == [] and data["top_conversations"] == []


def test_custom_summary_and_bad_parameters(api):
    ok = api.get("/api/usage/summary/", {"period": "custom", "from": "2026-01-01", "to": "2026-01-03"})
    assert ok.status_code == 200 and len(ok.json()["by_day"]) == 3
    for params in [{"period": "custom", "from": "2026-01-01"}, {"period": "custom", "from": "x", "to": "y"},
                   {"period": "decade"}, {"top": "many"}]:
        response = api.get("/api/usage/summary/", params)
        assert response.status_code == 400, params
        assert response.json()["detail"]


# --- Prices -----------------------------------------------------------------


def test_price_table_and_history(api, test_price):
    ModelPrice.objects.create(
        model=MODEL,
        effective_from=timezone.now() - dt.timedelta(days=1),
        input_per_mtok=Decimal("1.5"),
        output_per_mtok=Decimal("10"),
        cache_write_5m_per_mtok=Decimal("2"),
        cache_write_1h_per_mtok=Decimal("4"),
        cache_read_per_mtok=Decimal("0.5"),
    )
    data = api.get("/api/usage/prices/").json()
    current = {p["model"]: p for p in data["current"]}
    assert current[MODEL]["input_per_mtok"] == 1.5
    assert current["claude-sonnet-5-5"]["source"] == "seed"
    assert len([p for p in data["history"] if p["model"] == MODEL]) == 2


PRICE = {
    "model": " Test-Model ",
    "input_per_mtok": "2",
    "output_per_mtok": "8",
    "cache_write_5m_per_mtok": "2.5",
    "cache_write_1h_per_mtok": "4",
    "cache_read_per_mtok": "0.2",
}


def test_manual_price_starts_now_by_default(api):
    before = timezone.now()
    response = api.post("/api/usage/prices/", PRICE, format="json")
    assert response.status_code == 201
    body = response.json()
    assert body["model"] == MODEL and body["source"] == "manual" and body["currency"] == "USD"
    created = ModelPrice.objects.get(pk=body["id"])
    assert before <= created.effective_from <= timezone.now()


def test_manual_price_with_an_effective_date(api):
    response = api.post("/api/usage/prices/", {**PRICE, "effective_from": "2026-10-01T00:00:00Z"}, format="json")
    assert response.status_code == 201
    assert ModelPrice.objects.get(pk=response.json()["id"]).effective_from == dt.datetime(
        2026, 10, 1, tzinfo=dt.timezone.utc
    )


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"model": "  "}, "model"),
        ({"input_per_mtok": "-1"}, "input_per_mtok"),
        ({"output_per_mtok": "abc"}, "output_per_mtok"),
        ({"cache_read_per_mtok": None}, "cache_read_per_mtok"),
        ({"effective_from": "yesterday"}, "effective_from"),
    ],
)
def test_manual_price_validation(api, change, field):
    response = api.post("/api/usage/prices/", {**PRICE, **change}, format="json")
    assert response.status_code == 400
    assert field in response.json()


def test_manual_price_missing_fields(api):
    response = api.post("/api/usage/prices/", {"model": MODEL}, format="json")
    assert response.status_code == 400
    assert {"input_per_mtok", "output_per_mtok", "cache_read_per_mtok"} <= set(response.json())


def test_two_versions_cannot_start_at_the_same_moment(api):
    payload = {**PRICE, "effective_from": "2026-10-01T00:00:00Z"}
    assert api.post("/api/usage/prices/", payload, format="json").status_code == 201
    response = api.post("/api/usage/prices/", payload, format="json")
    assert response.status_code == 400 and "effective_from" in response.json()


def test_refresh_endpoint(api, monkeypatch):
    monkeypatch.setattr(prices, "refresh", lambda: {"updated": [], "unchanged": ["x"], "errors": [], "source_url": "u"})
    assert api.post("/api/usage/prices/refresh/").json()["unchanged"] == ["x"]


def test_refresh_failure_is_a_clear_502(api, monkeypatch):
    def fail():
        raise prices.RefreshError("Could not fetch the pricing page: timed out")

    monkeypatch.setattr(prices, "refresh", fail)
    response = api.post("/api/usage/prices/refresh/")
    assert response.status_code == 502
    assert response.json()["detail"].startswith("Could not fetch")


def test_amounts_are_summed_unrounded_and_rounded_once(api, test_price, today):
    for thread in ("a", "b", "c"):
        record(local(today), thread_id=thread, cache_read_input_tokens=1)  # $0.0000005 each
    data = api.get("/api/usage/summary/", {"period": "today"}).json()
    # Each row rounds to 0 at six decimals; the total is round(0.0000015), not a sum of zeros.
    assert [c["cost_usd"] for c in data["top_conversations"]] == [0.0, 0.0, 0.0]
    assert data["totals"]["cost_usd"] == 0.000002


def test_a_refresh_racing_another_is_a_clear_409(api, monkeypatch):
    from django.db import IntegrityError

    def collide():
        raise IntegrityError("UNIQUE constraint failed: usage_modelprice.model, usage_modelprice.effective_from")

    monkeypatch.setattr(prices, "refresh", collide)
    response = api.post("/api/usage/prices/refresh/")
    assert response.status_code == 409
    assert "another refresh" in response.json()["detail"].lower()


def test_a_refresh_while_another_runs_is_a_409(api, monkeypatch):
    from usage import api as usage_api

    monkeypatch.setattr(prices, "refresh", lambda: pytest.fail("must not refresh twice at once"))
    assert usage_api.REFRESH_LOCK.acquire(blocking=False)
    try:
        response = api.post("/api/usage/prices/refresh/")
    finally:
        usage_api.REFRESH_LOCK.release()
    assert response.status_code == 409 and response.json()["detail"]


def test_threads_of_other_features_are_reported_with_their_origin(api, test_price, today):
    Conversation.objects.create(thread_id="t1", title="Prep for Acme")
    record(local(today), thread_id="t1", input_tokens=1_000_000)
    record(local(today), thread_id="opportunity:42", input_tokens=2_000_000)
    top = api.get("/api/usage/summary/", {"period": "today"}).json()["top_conversations"]
    assert [(c["thread_id"], c["origin"], c["subject_id"]) for c in top] == [
        ("opportunity:42", "opportunity", "42"), ("t1", "assistant", None),
    ]
