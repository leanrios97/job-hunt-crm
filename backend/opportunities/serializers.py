from rest_framework import serializers

from tracker.models import JobApplication

from . import matching
from .models import FetchRun, Opportunity, SearchPreferences

MAX_KEYWORDS = 20
MAX_KEYWORD_LENGTH = 60
MAX_DISMISS_REASON = 300
MAX_MONTHLY_SALARY = 1_000_000


class OpportunitySerializer(serializers.ModelSerializer):
    class Meta:
        model = Opportunity
        fields = [
            "id", "source", "external_id", "url", "title", "company_name", "description",
            "salary_min", "salary_max", "salary_currency", "salary_period", "work_mode", "location",
            "countries", "seniority", "tags", "published_at", "applications_count", "score", "reasons",
            "status", "dismiss_reason", "application", "ai_score", "ai_summary", "ai_strengths", "ai_gaps",
            "ai_model", "ai_cost_usd", "ai_analyzed_at", "fetched_at",
        ]
        read_only_fields = fields


class FetchRunSerializer(serializers.ModelSerializer):
    class Meta:
        model = FetchRun
        fields = [
            "id", "source", "trigger", "started_at", "finished_at", "ok", "fetched_count", "new_count",
            "filtered_count", "high_score_count", "error_code", "error", "retry_at",
        ]
        read_only_fields = fields


class DismissSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=MAX_DISMISS_REASON, required=False, allow_blank=True, default="")


def _subset(values, allowed, field):
    unknown = [v for v in values if v not in allowed]
    if unknown:
        raise serializers.ValidationError(f"Unknown {field}: {', '.join(map(str, unknown))}.")
    return list(dict.fromkeys(values))


class SearchPreferencesSerializer(serializers.ModelSerializer):
    keywords = serializers.ListField(
        child=serializers.CharField(max_length=MAX_KEYWORD_LENGTH, allow_blank=True, trim_whitespace=True),
        required=False,
    )
    work_modes = serializers.ListField(child=serializers.CharField(), required=False)
    countries = serializers.ListField(child=serializers.CharField(), required=False)
    seniorities = serializers.ListField(child=serializers.CharField(), required=False)
    min_salary_usd = serializers.IntegerField(
        min_value=0, max_value=MAX_MONTHLY_SALARY, allow_null=True, required=False
    )
    # The options the countries field accepts, for the form (read-only).
    geography_options = serializers.SerializerMethodField()

    class Meta:
        model = SearchPreferences
        fields = [
            "keywords", "work_modes", "countries", "min_salary_usd", "seniorities", "enabled",
            "geography_options", "updated_at",
        ]
        read_only_fields = ["updated_at"]

    def get_geography_options(self, obj):
        return matching.GEOGRAPHY

    def validate_keywords(self, value):
        seen, keywords = set(), []
        for keyword in value:
            key = keyword.casefold()
            if keyword and key not in seen:
                seen.add(key)
                keywords.append(keyword)
        if len(keywords) > MAX_KEYWORDS:
            raise serializers.ValidationError(f"Use at most {MAX_KEYWORDS} keywords.")
        return keywords

    def validate_work_modes(self, value):
        return _subset(value, JobApplication.WorkMode.values, "work modes")

    def validate_countries(self, value):
        return _subset(value, matching.GEOGRAPHY, "places")

    def validate_seniorities(self, value):
        return _subset(value, JobApplication.Seniority.values, "seniorities")
