"""/api/opportunities/: the search settings views: the effective configuration and the exclusion
rules (preview, apply, undo).

NOTE: like the rest of this API these endpoints have no authentication (a pre-existing,
project-wide decision: the CRM is a single-user app behind its own network boundary). They are
bounded instead: no network, no model, at most RULES_MAX_ROWS rows read (in chunks, only the fields
the rules need, a description cut to what the detector reads), the rules are evaluated OUTSIDE any
transaction (only short chunked UPDATEs run inside one) and the three rules endpoints share one
throttle (scope "rules").
"""

from collections.abc import Mapping

from django.db import OperationalError
from rest_framework import serializers, status
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import effective, exclusion, service
from .serializers import RulesFieldsSerializer

PREVIEW_SAMPLES = 20
_RULE_FIELDS = effective.RULE_FIELDS

class RulesThrottle(AnonRateThrottle):
    """Per-client limit on the rules endpoints (rate in REST_FRAMEWORK, scope "rules")."""

    scope = "rules"


def _busy():
    return Response(
        {"detail": "The database is busy. Try again in a moment.", "code": "busy"}, status=status.HTTP_409_CONFLICT
    )


@api_view(["GET"])
def effective_preferences(request):
    """Every search parameter as it is in force right now, with where it comes from. Read-only;
    each block fails on its own (see effective.py)."""
    return Response(effective.build())


class _ApplyRulesSerializer(RulesFieldsSerializer):
    """The candidate rules of an apply: the preview's `affected` number must come with them."""

    confirm_count = serializers.IntegerField(min_value=0)


class _Candidate:
    """The candidate rules of a preview/apply: the request's fields, the saved ones for the rest."""

    def __init__(self, request, serializer=RulesFieldsSerializer):
        if not isinstance(request.data, Mapping):
            raise ValidationError({"body": ["Send a JSON object with the candidate rules."]})
        data = serializer(data=request.data)
        data.is_valid(raise_exception=True)
        saved = service.peek_preferences()
        for name in _RULE_FIELDS:
            setattr(self, name, data.validated_data.get(name, getattr(saved, name)))
        self.confirm_count = data.validated_data.get("confirm_count")


@api_view(["POST"])
@throttle_classes([RulesThrottle])
def rules_preview(request):
    """What the candidate rules would dismiss among the visible new rows. Read-only."""
    found, scanned, truncated = exclusion.find_matches(_Candidate(request))
    return Response(
        {
            "affected": len(found),
            **exclusion.tally(found),
            "samples": [
                {"id": m.id, "title": m.title, "source": m.source, "kind": m.kind, "rule": m.reason, "evidence": m.evidence}
                for m in found[:PREVIEW_SAMPLES]
            ],
            "scanned": scanned,
            "truncated": truncated,
        }
    )


@api_view(["POST"])
@throttle_classes([RulesThrottle])
def rules_apply(request):
    """Dismisses what the candidate rules match (new, visible, unlinked, not restored rows only),
    with the rule code as the dismiss reason. The body carries `confirm_count`, the `affected`
    number the preview announced: when the real count differs (the inbox changed since) nothing is
    changed and the answer is 409 {"code": "preview_changed", "affected": N}. The rules are
    evaluated before the transaction; inside it only chunked UPDATEs run, and a locked database
    answers 409 {"code": "busy"}. Idempotent; the rows can be restored. Does NOT save the preferences."""
    candidate = _Candidate(request, _ApplyRulesSerializer)
    found, scanned, truncated = exclusion.find_matches(candidate)
    if len(found) != candidate.confirm_count:
        return Response(
            {"detail": "The inbox changed since the preview.", "code": "preview_changed", "affected": len(found)},
            status=status.HTTP_409_CONFLICT,
        )
    try:
        dismissed = exclusion.dismiss_matches(found)
    except OperationalError:
        return _busy()
    return Response({"dismissed": dismissed, **exclusion.tally(found), "scanned": scanned, "truncated": truncated})


@api_view(["POST"])
@throttle_classes([RulesThrottle])
def rules_undo(request):
    """Restores every visible row the exclusion rules dismissed (status new, no dismiss reason) and
    exempts it from the rules, so they never take it back. Chunked; a locked database answers 409
    {"code": "busy"}."""
    try:
        restored, by_rule = exclusion.undo_dismissals()
    except OperationalError:
        return _busy()
    return Response({"restored": restored, "by_rule": by_rule})
