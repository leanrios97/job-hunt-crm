"""Use cases of the usage app, called by the API layer."""

from django.db import transaction
from django.utils import timezone

from . import repositories
from .models import ModelPrice
from .pricing import PriceBook


def create_manual_price(validated_data):
    """Store a price version typed by the user. IntegrityError means (model, effective_from) exists."""
    fields = {**validated_data, "source": ModelPrice.Source.MANUAL}
    fields.setdefault("effective_from", timezone.now())
    with transaction.atomic():
        return repositories.create_price(**fields)


def price_overview():
    """(current price per model sorted by model name, every version)."""
    current = PriceBook().current(timezone.now())
    return [current[m] for m in sorted(current)], repositories.all_prices()
