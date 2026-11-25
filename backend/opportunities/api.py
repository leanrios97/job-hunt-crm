"""/api/opportunities/: the inbox, its actions, the search preferences and the runs."""

from collections.abc import Mapping

from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action, api_view, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.filters import OrderingFilter
from rest_framework.permissions import SAFE_METHODS
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import analysis, insights, post_analysis, service
from .ordering import ORDERINGS, StableOrderingFilter
from .models import FetchRun, Opportunity, Source
from .serializers import (
    DismissSerializer,
    FetchRunSerializer,
    OpportunitySerializer,
    SearchPreferencesSerializer,
)

def _sources_param(params):
    """The `source` query parameter as a list of keys (None when absent). 400 on an unknown key."""
    keys = [key.strip() for key in (params.get("source") or "").split(",") if key.strip()]
    unknown = [key for key in keys if key not in Source.values]
    if unknown:
        raise ValidationError({"source": [f"Unknown source: {', '.join(unknown)}."]})
    return keys or None


def _conflict(message, code="conflict", **extra):
    return Response({"detail": message, "code": code, **extra}, status=status.HTTP_409_CONFLICT)


class OpportunityViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """The inbox. `?status=`, `?kind=job|post`, `?source=a,b`, `?work_mode=`, `?min_score=`,
    `?ordering=<field>|-<field>` over ORDERINGS (default: best score, then newest)."""

    queryset = service.inbox_queryset()
    serializer_class = OpportunitySerializer
    filter_backends = [StableOrderingFilter]
    ordering_fields = ORDERINGS
    ordering = ["-score", "-published_at", "-id"]

    def get_queryset(self):
        rows = super().get_queryset()
        if self.action == "list":
            # Detail and actions keep working for a hidden row's id.
            rows = rows.visible()
        params = self.request.query_params
        kind = params.get("kind")
        if kind and kind not in Opportunity.Kind.values:
            raise ValidationError({"kind": [f"Use one of: {', '.join(Opportunity.Kind.values)}."]})
        sources = _sources_param(params)
        min_score = None
        if params.get("min_score"):
            try:
                min_score = int(params["min_score"])
            except ValueError as exc:
                raise ValidationError({"min_score": ["Use a whole number."]}) from exc
        return service.filter_inbox(
            rows, status=params.get("status"), kind=kind, sources=sources,
            work_mode=params.get("work_mode"), min_score=min_score,
        )

    def _transition(self, name, reason="", category=""):
        try:
            opportunity = service.transition(self.get_object(), name, reason, category)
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
        return self._transition("dismiss", data.validated_data["note"], data.validated_data["category"])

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
            if opportunity.kind == Opportunity.Kind.POST:
                # A post nobody has read yet is read first (role, company, contact).
                post_analysis.enrich(opportunity)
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


def _date_param(params, name):
    """An optional YYYY-MM-DD query parameter as a date. 400 on anything else."""
    value = (params.get(name) or "").strip()
    if not value:
        return None
    try:
        parsed = parse_date(value)
    except ValueError:
        parsed = None
    if parsed is None:
        raise ValidationError({name: ["Use a date as YYYY-MM-DD."]})
    return parsed


@api_view(["GET"])
def dismissal_insights(request):
    """Why postings get dismissed: `?from=&to=` (inclusive local days over dismissed_at) and
    `?source=a,b`. Read-only; see insights.py for the shape."""
    params = request.query_params
    start, end = _date_param(params, "from"), _date_param(params, "to")
    if start and end and start > end:
        raise ValidationError({"to": ["Must be on or after `from`."]})
    return Response(insights.insights(start, end, _sources_param(params)))


def _latest_run(source):
    run = service.latest_run(source)
    return FetchRunSerializer(run).data if run else None


@api_view(["GET"])
def summary(request):
    """Counts per status (the inbox tabs and the dashboard card), the last run, the score
    thresholds the UI colors with, AI spend."""
    # An abandoned run would otherwise read "running" forever: closed once, before the runs are read.
    service.close_stale_runs()
    stats = service.inbox_summary(_sources_param(request.query_params))
    return Response(
        {
            "counts": stats["counts"],
            "by_kind": stats["by_kind"],
            "by_source": stats["by_source"],
            "latest_run": _latest_run(Source.GETONBOARD),
            # The LinkedIn (Apify) sources have their own runs; null until they have run.
            "latest_linkedin_run": _latest_run(Source.LINKEDIN),
            "latest_linkedin_post_run": _latest_run(Source.LINKEDIN_POST),
            # Visible new posts the model has not read yet (the run's analysis cap, or no AI, left them).
            "posts_pending_analysis": stats["posts_pending_analysis"],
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
    service.close_stale_runs()
    return Response({"run": _latest_run(Source.GETONBOARD)})


@api_view(["POST"])
def run_now(request):
    """ "Search now": runs synchronously, within service.MANUAL_BUDGET_SECONDS in total.

    Optional JSON body `sources`: a non-empty list of unique source keys; omitted means all. The
    answer is the Get on Board run (as always) plus `sources`: one outcome per selected source."""
    sources = None
    if not isinstance(request.data, Mapping):
        raise ValidationError({"body": ['Send a JSON object, for example {"sources": ["linkedin"]}, or no body at all.']})
    if "sources" in request.data:
        sources = request.data["sources"]
        valid = (
            isinstance(sources, list)
            and sources
            and all(isinstance(s, str) and s in service.MANUAL_SOURCES for s in sources)
            and len(set(sources)) == len(sources)
        )
        if not valid:
            raise ValidationError({"sources": [f"Use a non-empty list of unique sources from: {', '.join(service.MANUAL_SOURCES)}."]})
    try:
        run, outcomes = service.search(FetchRun.Trigger.MANUAL, sources=sources)
    except service.RunInProgress:
        return _conflict("A search is already running. Try again in a minute.", "run_in_progress")
    # Without Get on Board in the selection, the top level keeps describing its latest stored run.
    top = FetchRunSerializer(run).data if run else (_latest_run(Source.GETONBOARD) or {})
    return Response({**top, "sources": outcomes})


class PreferencesWriteThrottle(AnonRateThrottle):
    """Per-client limit on preference writes (rate in REST_FRAMEWORK, scope "preferences_write"); reads are free."""

    scope = "preferences_write"

    def allow_request(self, request, view):
        return request.method in SAFE_METHODS or super().allow_request(request, view)


@api_view(["GET", "PUT", "PATCH"])
@throttle_classes([PreferencesWriteThrottle])
def preferences(request):
    if request.method == "GET":
        # A read never creates the row: a fresh install answers the defaults.
        return Response(SearchPreferencesSerializer(service.peek_preferences()).data)
    prefs = service.load_preferences()
    serializer = SearchPreferencesSerializer(prefs, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)
