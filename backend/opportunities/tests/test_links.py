"""URL helpers: comparing a posting's URL with the applications' job URLs."""

import pytest

from opportunities.links import comparable_url


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("https://WWW.Getonbrd.com/jobs/a/", "https://www.getonbrd.com/jobs/a"),
        ("HTTPS://www.getonbrd.com/jobs/a", "https://www.getonbrd.com/jobs/a"),
        ("https://x.com/jobs/a#apply", "https://x.com/jobs/a"),
        ("https://x.com/jobs/a?utm_source=li&utm_medium=social", "https://x.com/jobs/a"),
        ("https://x.com/jobs/a?gclid=1&fbclid=2&ref=feed&trk=abc&UTM_Campaign=c", "https://x.com/jobs/a"),
        ("https://x.com/view?id=5&utm_campaign=c", "https://x.com/view?id=5"),
        ("https://x.com/view?b=2&a=1", "https://x.com/view?a=1&b=2"),
        ("https://x.com/", "https://x.com"),
    ],
)
def test_equivalent_urls_compare_equal(a, b):
    assert comparable_url(a) == comparable_url(b)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        # The query identifies the posting on many boards: it is kept.
        ("https://x.com/view?id=1", "https://x.com/view?id=2"),
        # Paths are case-sensitive; only the host is not.
        ("https://x.com/jobs/ABC", "https://x.com/jobs/abc"),
        ("https://x.com/jobs/a", "https://y.com/jobs/a"),
    ],
)
def test_different_postings_stay_different(a, b):
    assert comparable_url(a) != comparable_url(b)


@pytest.mark.parametrize("value", ["", None, "   "])
def test_an_empty_url_compares_as_empty(value):
    assert comparable_url(value) == ""
