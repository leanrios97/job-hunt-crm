"""Routes of the integration endpoints. Mounted by config/urls.py before `content.urls`."""

from django.shortcuts import get_object_or_404
from django.urls import path
from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ..models import ContentProject
from ..serializers import IdeaSerializer
from . import ai


class SuggestIdeasSerializer(serializers.Serializer):
    count = serializers.IntegerField(required=False, min_value=1, max_value=ai.MAX_COUNT, default=ai.DEFAULT_COUNT)


def _conflict(message, code, **extra):
    return Response({"detail": message, "code": code, **extra}, status=status.HTTP_409_CONFLICT)


@api_view(["GET"])
def ai_budget(request):
    """Today's AI spend, the daily cap and what is left of it."""
    return Response(ai.budget())


@api_view(["POST"])
def suggest_ideas(request, pk):
    """Asks Claude for new ideas for the project. Only ever called by a button press."""
    project = get_object_or_404(ContentProject, pk=pk)
    data = SuggestIdeasSerializer(data=request.data or {})
    data.is_valid(raise_exception=True)
    try:
        ideas, cost = ai.suggest_ideas(project, data.validated_data["count"])
    except ai.DailyCapReached as exc:
        return _conflict(
            str(exc), "daily_cap_reached",
            daily_cap_usd=float(exc.cap), spent_today_usd=float(round(exc.spent, 6)),
        )
    except ai.IdeasInProgress as exc:
        return _conflict(str(exc), "in_progress")
    except ai.IdeasUnavailable as exc:
        return Response({"detail": str(exc), "code": "not_configured"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    except ai.IdeasFailed as exc:
        return Response({"detail": str(exc), "code": exc.code}, status=status.HTTP_502_BAD_GATEWAY)
    return Response(
        {
            "ideas": IdeaSerializer(ideas, many=True).data,
            "cost_usd": float(round(cost, 6)),
            "budget": ai.budget(),
        },
        status=status.HTTP_201_CREATED,
    )


urlpatterns = [
    path("ai-budget/", ai_budget, name="content-ai-budget"),
    path("projects/<int:pk>/suggest-ideas/", suggest_ideas, name="content-suggest-ideas"),
]
