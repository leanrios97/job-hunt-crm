"""/api/usage/: usage summary, price table and price versions."""

import datetime as dt
import threading

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import periods, prices, summary
from .models import PRICE_DECIMALS, PRICE_DIGITS, PRICE_FIELDS, ModelPrice
from .pricing import PriceBook

# One price refresh at a time in this process; across processes the (model,
# effective_from) uniqueness turns a collision into a 409 below.
REFRESH_LOCK = threading.Lock()


def _price_field():
    return serializers.DecimalField(
        max_digits=PRICE_DIGITS, decimal_places=PRICE_DECIMALS, min_value=0, coerce_to_string=False
    )


class ModelPriceSerializer(serializers.ModelSerializer):
    effective_from = serializers.DateTimeField(required=False)

    class Meta:
        model = ModelPrice
        fields = [
            "id", "model", *PRICE_FIELDS,
            "currency", "effective_from", "source", "source_url", "created_at",
        ]
        read_only_fields = ["currency", "source", "source_url", "created_at"]
        # The (model, effective_from) uniqueness is checked in create() with a clear message.
        validators = []

    def get_fields(self):
        fields = super().get_fields()
        for name in PRICE_FIELDS:
            fields[name] = _price_field()
        return fields

    def validate_model(self, value):
        value = value.strip().lower()
        if not value:
            raise serializers.ValidationError("This field may not be blank.")
        return value

    def create(self, validated_data):
        validated_data.setdefault("effective_from", timezone.now())
        validated_data["source"] = ModelPrice.Source.MANUAL
        try:
            with transaction.atomic():
                return super().create(validated_data)
        except IntegrityError as exc:
            raise serializers.ValidationError(
                {"effective_from": "This model already has a price starting at that moment."}
            ) from exc


def _date(value, name):
    if value in (None, ""):
        return None
    try:
        return dt.date.fromisoformat(value)
    except ValueError as exc:
        raise periods.PeriodError(f"'{name}' must be a date (YYYY-MM-DD).") from exc


@api_view(["GET"])
def usage_summary(request):
    params = request.query_params
    try:
        first, last = periods.period_range(
            params.get("period", "30d"),
            timezone.localdate(),
            _date(params.get("from"), "from"),
            _date(params.get("to"), "to"),
        )
        top = int(params.get("top", summary.DEFAULT_TOP))
    except periods.PeriodError as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except ValueError:
        return Response({"detail": "'top' must be a number."}, status=status.HTTP_400_BAD_REQUEST)
    top = min(max(top, 1), summary.MAX_TOP)
    return Response(summary.summarize(first, last, top=top))


@api_view(["GET", "POST"])
def price_list(request):
    if request.method == "POST":
        serializer = ModelPriceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        price = serializer.save()
        return Response(ModelPriceSerializer(price).data, status=status.HTTP_201_CREATED)
    book = PriceBook()
    now = timezone.now()
    current = book.current(now)
    return Response(
        {
            "current": ModelPriceSerializer([current[m] for m in sorted(current)], many=True).data,
            "history": ModelPriceSerializer(ModelPrice.objects.all(), many=True).data,
        }
    )


@api_view(["POST"])
def price_refresh(request):
    if not REFRESH_LOCK.acquire(blocking=False):
        return Response(
            {"detail": "A price refresh is already running. Try again in a moment."},
            status=status.HTTP_409_CONFLICT,
        )
    try:
        result = prices.refresh()
    except prices.RefreshError as exc:
        return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    except IntegrityError:
        # Another refresh (or a manual price) added the same version first; nothing was saved.
        return Response(
            {"detail": "Another refresh or price change saved a version first. Reload the prices and try again."},
            status=status.HTTP_409_CONFLICT,
        )
    finally:
        REFRESH_LOCK.release()
    return Response(result)
