"""The assistant reports calls with the token fields and kind usage stores (llm keeps its own copy)."""

from assistant import llm
from usage.models import DEFAULT_KIND, TOKEN_FIELDS


def test_the_assistant_reports_every_stored_token_field():
    assert llm.CALL_FIELDS == TOKEN_FIELDS


def test_a_plain_request_is_reported_with_the_stored_default_kind():
    assert llm.PLAIN_KIND == DEFAULT_KIND
