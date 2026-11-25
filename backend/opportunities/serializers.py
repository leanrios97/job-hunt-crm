from rest_framework import serializers

from tracker.models import JobApplication

from . import english, matching, tunables
from .models import FetchRun, Opportunity, SearchPreferences

# Keep the frontend's static fallback in sync (modules/opportunities/model/rules.ts): the effective
# payload also sends these as `rules_limits`.
MAX_BLOCKED_ENTRIES = 50
MIN_PHRASE_LENGTH, MIN_COMPANY_LENGTH, MAX_BLOCKED_LENGTH = 3, 2, 80
MAX_KEYWORDS = 20
MAX_KEYWORD_LENGTH = 60
MAX_DISMISS_REASON = 300
MAX_MONTHLY_SALARY = 1_000_000
MAX_POST_QUERIES = 10
MAX_POST_QUERY_LENGTH = 500


class _StrictCharField(serializers.CharField):
    """Text only: DRF's CharField would turn a number into its text."""

    def to_internal_value(self, data):
        if not isinstance(data, str):
            self.fail("invalid")
        return super().to_internal_value(data)


class OpportunitySerializer(serializers.ModelSerializer):
    class Meta:
        model = Opportunity
        fields = [
            "id", "source", "external_id", "url", "title", "company_name", "description",
            "salary_min", "salary_max", "salary_currency", "salary_period", "work_mode", "location",
            "countries", "seniority", "tags", "published_at", "applications_count", "score", "reasons",
            "status", "dismiss_reason", "dismiss_category", "dismiss_filters", "dismissed_at", "application", "ai_score", "ai_summary", "ai_strengths", "ai_gaps",
            "ai_model", "ai_cost_usd", "ai_analyzed_at", "fetched_at",
            "kind", "author_name", "author_headline", "author_url", "contact_channel", "contact_value",
            "english_level", "rule_evidence",
        ]
        read_only_fields = fields


class FetchRunSerializer(serializers.ModelSerializer):
    class Meta:
        model = FetchRun
        fields = [
            "id", "source", "trigger", "started_at", "finished_at", "ok", "fetched_count", "new_count",
            "filtered_count", "high_score_count", "rejected_by_rule", "error_code", "error", "retry_at",
        ]
        read_only_fields = fields


class DismissSerializer(serializers.Serializer):
    """A user dismissal: the category is required (closed list), the note is optional free text."""

    category = serializers.ChoiceField(choices=Opportunity.DismissCategory.choices)
    note = serializers.CharField(max_length=MAX_DISMISS_REASON, required=False, allow_blank=True, default="")


def _subset(values, allowed, field):
    unknown = [v for v in values if v not in allowed]
    if unknown:
        raise serializers.ValidationError(f"Unknown {field}: {', '.join(map(str, unknown))}.")
    return list(dict.fromkeys(values))


def _blocked_list(value, label, minimum):
    """Trimmed, blank entries dropped, duplicates (ignoring case) removed; each entry minimum..80 chars."""
    seen, cleaned = set(), []
    for entry in value:
        entry = entry.strip()
        if not entry or entry.casefold() in seen:
            continue
        if not minimum <= len(entry) <= MAX_BLOCKED_LENGTH:
            raise serializers.ValidationError(
                f"Each {label} must have between {minimum} and {MAX_BLOCKED_LENGTH} characters."
            )
        seen.add(entry.casefold())
        cleaned.append(entry)
    if len(cleaned) > MAX_BLOCKED_ENTRIES:
        raise serializers.ValidationError(f"Use at most {MAX_BLOCKED_ENTRIES} entries.")
    return cleaned


class RulesFieldsSerializer(serializers.Serializer):
    """The exclusion rules: shared by the preferences and by the preview/apply candidates."""

    max_english_level = serializers.ChoiceField(choices=english.MAX_LEVELS, required=False)
    english_unspecified = serializers.ChoiceField(choices=english.UNSPECIFIED_POLICIES, required=False)
    # max_length is checked after cleaning (so duplicates and blanks do not count) in validate_*.
    blocked_phrases = serializers.ListField(child=_StrictCharField(allow_blank=True, trim_whitespace=True), required=False)
    blocked_companies = serializers.ListField(child=_StrictCharField(allow_blank=True, trim_whitespace=True), required=False)

    def validate_blocked_phrases(self, value):
        return _blocked_list(value, "phrase", MIN_PHRASE_LENGTH)

    def validate_blocked_companies(self, value):
        return _blocked_list(value, "company", MIN_COMPANY_LENGTH)


def _override_field(name):
    low, high = tunables.TUNABLES[name].range
    return serializers.IntegerField(min_value=low, max_value=high, allow_null=True, required=False)


class SearchPreferencesSerializer(RulesFieldsSerializer, serializers.ModelSerializer):
    max_age_days = _override_field("max_age_days")
    jobs_limit_per_keyword = _override_field("jobs_limit_per_keyword")
    max_keywords_per_run = _override_field("max_keywords_per_run")
    posts_per_query = _override_field("posts_per_query")
    posts_max_queries = _override_field("posts_max_queries")
    # The values max_english_level accepts, for the form (read-only).
    english_level_options = serializers.SerializerMethodField()
    keywords = serializers.ListField(
        child=serializers.CharField(max_length=MAX_KEYWORD_LENGTH, allow_blank=True, trim_whitespace=True),
        required=False,
    )
    post_queries = serializers.ListField(
        child=_StrictCharField(max_length=MAX_POST_QUERY_LENGTH, trim_whitespace=True),
        required=False, max_length=MAX_POST_QUERIES,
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
            "keywords", "post_queries", "work_modes", "countries", "min_salary_usd", "seniorities", "enabled",
            "max_english_level", "english_unspecified", "blocked_phrases", "blocked_companies",
            "max_age_days", "jobs_limit_per_keyword", "max_keywords_per_run", "posts_per_query", "posts_max_queries",
            "geography_options", "english_level_options", "updated_at",
        ]
        read_only_fields = ["updated_at"]

    def get_geography_options(self, obj):
        return matching.GEOGRAPHY

    def get_english_level_options(self, obj):
        return english.MAX_LEVELS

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

    def validate_post_queries(self, value):
        return list(dict.fromkeys(query for query in value if query))

    def validate_work_modes(self, value):
        return _subset(value, JobApplication.WorkMode.values, "work modes")

    def validate_countries(self, value):
        return _subset(value, matching.GEOGRAPHY, "places")

    def validate_seniorities(self, value):
        return _subset(value, JobApplication.Seniority.values, "seniorities")
