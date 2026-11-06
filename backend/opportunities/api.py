"""/api/opportunities/: the inbox, its actions, the search preferences and the runs."""

from django.conf import settings
from django.db.models import Count
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.exceptions import ValidationError
from rest_framework.filters import OrderingFilter
from rest_framework.response import Response

from . import analysis, service
from .models import FetchRun, Opportunity, SearchPreferences
from .serializers import (
    DismissSerializer,
    FetchRunSerializer,
    OpportunitySerializer,
    SearchPreferencesSerializer,
)

ORDERINGS = ["score", "published_at"]


def _conflict(message, code="conflict", **extra):
    return Response({"detail": message, "code": code, **extra}, status=status.HTTP_409_CONFLICT)


class OpportunityViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """The inbox. `?status=`, `?work_mode=`, `?min_score=`, `?ordering=-score|-published_at`."""

    queryset = Opportunity.objects.all()
    serializer_class = OpportunitySerializer
    filter_backends = [OrderingFilter]
    ordering_fields = ORDERINGS
    ordering = ["-score", "-published_at", "-id"]

    def get_queryset(self):
        rows = super().get_queryset()
        params = self.request.query_params
        if params.get("status"):
            rows = rows.filter(status=params["status"])
        if params.get("work_mode"):
            rows = rows.filter(work_mode=params["work_mode"])
        if params.get("min_score"):
            try:
                rows = rows.filter(score__gte=int(params["min_score"]))
            except ValueError as exc:
                raise ValidationError({"min_score": ["Use a whole number."]}) from exc
        return rows

    def _transition(self, name, reason=""):
        try:
            opportunity = service.transition(self.get_object(), name, reason)
        except service.InvalidTransition as exc:
            return _conflict(str(exc))
        return Response(self.get_serializer(opportunity).data)

    @action(detail=True, methods=["post"])
    def save(self, request, pk=None):
        return self._transition("save")

    @action(detail=True, methods=["post"])
    def restore(self, request, pk=None):
        return self._transition("restore")

    @action(detail=True, methods=["post"])
    def dismiss(self, request, pk=None):
        data = DismissSerializer(data=request.data or {})
        data.is_valid(raise_exception=True)
        return self._transition("dismiss", data.validated_data["reason"])

    @action(detail=True, methods=["post"])
    def apply(self, request, pk=None):
        try:
            opportunity, created = service.apply(self.get_object())
        except service.InvalidTransition as exc:
            return _conflict(str(exc))
        # 200 when an application already tracked the posting and was linked instead.
        return Response(
            {**self.get_serializer(opportunity).data, "already_tracked": not created},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @action(detail=True, methods=["post"])
    def analyze(self, request, pk=None):
        opportunity = self.get_object()
        try:
            opportunity = analysis.analyze(opportunity)
        except analysis.DailyCapReached as exc:
            return _conflict(
                str(exc), "daily_cap_reached", daily_cap_usd=float(exc.cap), spent_today_usd=float(round(exc.spent, 6))
            )
        except analysis.AnalysisInProgress as exc:
            return _conflict(str(exc), "analysis_in_progress")
        except analysis.AnalysisUnavailable as exc:
            return Response(
                {"detail": str(exc), "code": "not_configured"}, status=status.HTTP_503_SERVICE_UNAVAILABLE
            )
        except analysis.AnalysisFailed as exc:
            return Response({"detail": str(exc), "code": exc.code}, status=status.HTTP_502_BAD_GATEWAY)
        return Response(self.get_serializer(opportunity).data)


def _latest_run():
    # An abandoned run would otherwise read "running" forever.
    service.close_stale_runs()
    run = FetchRun.objects.order_by("-started_at", "-id").first()
    return FetchRunSerializer(run).data if run else None


@api_view(["GET"])
def summary(request):
    """Counts per status (the inbox tabs and the dashboard card), the last run, the score
    thresholds the UI colors with, AI spend."""
    counts = dict.fromkeys(Opportunity.Status.values, 0)
    for row in Opportunity.objects.values("status").annotate(n=Count("id")):
        counts[row["status"]] = row["n"]
    return Response(
        {
            "counts": counts,
            "latest_run": _latest_run(),
            "score_thresholds": {"high": service.HIGH_SCORE, "medium": service.MEDIUM_SCORE},
            "ai": {
                "model": settings.OPPORTUNITY_AI_MODEL,
                "daily_cap_usd": float(analysis.daily_cap()),
                "spent_today_usd": float(round(analysis.spent_today(timezone.now()), 6)),
            },
        }
    )


@api_view(["GET"])
def latest_run(request):
    return Response({"run": _latest_run()})


@api_view(["POST"])
def run_now(request):
    """ "Search now": runs synchronously (bounded by service.RUN_BUDGET_SECONDS)."""
    try:
        run = service.fetch_opportunities(FetchRun.Trigger.MANUAL)
    except service.RunInProgress:
        return _conflict("A search is already running. Try again in a minute.", "run_in_progress")
    return Response(FetchRunSerializer(run).data)


@api_view(["GET", "PUT", "PATCH"])
def preferences(request):
    prefs = SearchPreferences.load()
    if request.method == "GET":
        return Response(SearchPreferencesSerializer(prefs).data)
    serializer = SearchPreferencesSerializer(prefs, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)
