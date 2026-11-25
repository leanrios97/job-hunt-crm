"""The stale window must outlast the longest scheduled run, with the largest tunable values."""

from opportunities import post_analysis, service, tunables


def test_the_longest_scheduled_run_ends_before_the_stale_window(settings):
    settings.APIFY_KEYWORD_TIMEOUT_SECONDS = 120
    settings.APIFY_SCHEDULED_TIMEOUT_SECONDS = 600
    max_keywords = tunables.TUNABLES["max_keywords_per_run"].range[1]
    # LinkedIn jobs: one actor run per keyword, all inside the scheduled timeout.
    jobs = min(max_keywords * settings.APIFY_KEYWORD_TIMEOUT_SECONDS, settings.APIFY_SCHEDULED_TIMEOUT_SECONDS)
    # Posts: one actor run, then analyses until the deadline, plus the call that was already running.
    posts = (
        settings.APIFY_KEYWORD_TIMEOUT_SECONDS + service.POSTS_SCHEDULED_DEADLINE_SECONDS + post_analysis.CALL_TIMEOUT_SECONDS
    )
    getonboard = service.RUN_BUDGET_SECONDS
    assert max(jobs, posts, getonboard) < service.RUN_STALE_MINUTES * 60


def test_the_default_stale_window_is_fifteen_minutes():
    assert service.RUN_STALE_MINUTES == 15
