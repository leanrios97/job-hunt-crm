import pytest
from django.db import IntegrityError
from django.utils import timezone

from usage import services
from usage.models import PRICE_FIELDS, ModelPrice


def test_manual_prices_are_versioned_by_model_and_moment(db):
    at = timezone.now()
    fields = {"model": "m", "effective_from": at, **dict.fromkeys(PRICE_FIELDS, 1)}
    price = services.create_manual_price(fields)
    assert price.source == ModelPrice.Source.MANUAL
    with pytest.raises(IntegrityError):
        services.create_manual_price(fields)
    current, history = services.price_overview()
    assert "m" in [p.model for p in current] and price in list(history)
