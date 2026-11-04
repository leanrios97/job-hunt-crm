"""/api/usage/: usage summary, price table and price versions."""

import datetime as dt

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import prices, summary
from .models import ModelPrice
from .pricing import PriceBook

HTTP_BAD_GATEWAY = 502


class ModelPriceSerializer(serializers.ModelSerializer):
    input_per_mtok = serializers.DecimalField(max_digits=12, decimal_places=6, min_value=0, coerce_to_string=False)
    output_per_mtok = serializers.DecimalField(max_digits=12, decimal_places=6, min_value=0, coerce_to_string=False)
    cache_write_5m_per_mtok = serializers.DecimalField(
        max_digits=12, decimal_places=6, min_value=0, coerce_to_string=False
    )
    cache_write_1h_per_mtok = serializers.DecimalField(
        max_digits=12, decimal_places=6, min_value=0, coerce_to_string=False
    )
    cache_read_per_mtok = serializers.DecimalField(
        max_digits=12, decimal_places=6, min_value=0, coerce_to_string=False
    )
    effective_from = serializers.DateTimeField(required=False)

    class Meta:
        model = ModelPrice
        fields = [
            "id", "model",
            "input_per_mtok", "output_per_mtok", "cache_write_5m_per_mtok", "cache_write_1h_per_mtok",
            "cache_read_per_mtok", "currency", "effective_from", "source", "source_url", "created_at",
        ]
        read_only_fields = ["currency", "source", "source_url", "created_at"]
        # The (model, effective_from) uniqueness is checked in create() with a clear message.
        validators = []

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
        raise summary.PeriodError(f"'{name}' must be a date (YYYY-MM-DD).") from exc


@api_view(["GET"])
def usage_summary(request):
    params = request.query_params
    try:
        first, last = summary.period_range(
            params.get("period", "30d"),
            timezone.localdate(),
            _date(params.get("from"), "from"),
            _date(params.get("to"), "to"),
        )
        top = int(params.get("top", summary.DEFAULT_TOP))
    except summary.PeriodError as exc:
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
    try:
        result = prices.refresh()
    except prices.RefreshError as exc:
        return Response({"detail": str(exc)}, status=HTTP_BAD_GATEWAY)
    return Response(result)
