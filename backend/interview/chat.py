"""Profile interview turns, run on the CRM assistant's chat runtime.

The assistant's ChatService (worker thread, lease, keepalives, deadline, turn limit,
usage recording) runs each turn on a graph built for it: the interviewer's prompt for
the session's current phase, the interviewer's own tools bound to the session, and the
assistant's checkpointer. The thread is the session's thread_id ("interview:<uuid>"),
so usage records carry that prefix and the daily cap sums them.

The model is the assistant's (assistant/llm.py MODEL): it is not configurable here.
"""

import datetime as dt
import functools
import logging
import threading
from decimal import Decimal, InvalidOperation
from pathlib import Path

from django.conf import settings
from django.utils import timezone

from assistant import llm
from assistant import service as assistant_service
from assistant.graph import build_graph
from assistant.leases import SqliteLeases
from assistant.service import LEASE_SECONDS, ChatService
from usage.pricing import PriceBook
from usage.spend import spent_usd

from . import tools
from .models import THREAD_PREFIX
from .prompts import build_system_prompt

logger = logging.getLogger(__name__)

DEFAULT_DAILY_CAP = "1.00"
# An interview runs through nine phases, so it gets more turns than an assistant thread.
MAX_USER_TURNS = 150
# Shown to the model as the page the user is on (see assistant.service.page_context_text).
ROUTE = "/profile/interview"


def daily_cap():
    """settings.INTERVIEW_AI_DAILY_USD_CAP as a Decimal; 0 disables interviews.

    A missing, unparsable or negative value falls back to DEFAULT_DAILY_CAP (with a
    warning) instead of failing every chat request.
    """
    raw = getattr(settings, "INTERVIEW_AI_DAILY_USD_CAP", DEFAULT_DAILY_CAP)
    try:
        cap = Decimal(str(raw).strip())
    except (InvalidOperation, ValueError):
        cap = None
    if cap is None or not cap.is_finite() or cap < 0:
        logger.warning(
            "Invalid INTERVIEW_AI_DAILY_USD_CAP %r: using the default of %s USD.", raw, DEFAULT_DAILY_CAP
        )
        return Decimal(DEFAULT_DAILY_CAP)
    return cap


def spent_today(now=None):
    """What interview turns cost since local midnight (settings.TIME_ZONE)."""
    now = now or timezone.now()
    midnight = timezone.make_aware(dt.datetime.combine(timezone.localdate(now), dt.time.min))
    return spent_usd(THREAD_PREFIX, midnight)


_price_checked = False


def _warn_if_unpriced(now):
    """Once per process: without a price for the model, spend counts as 0 and the cap
    never trips."""
    global _price_checked
    if _price_checked:
        return
    _price_checked = True
    try:
        if PriceBook().resolve(llm.MODEL, now) is None:
            logger.warning(
                "No price for Claude model %s: interview spend counts as 0, so "
                "INTERVIEW_AI_DAILY_USD_CAP cannot stop it. Add a price (Usage > Prices).",
                llm.MODEL,
            )
    except Exception:
        logger.exception("Could not check the price of %s", llm.MODEL)


def cap_reached(now=None):
    """Checked before a turn starts: a turn's cost is unknown up front, so a turn started
    just under the cap may end a little above it. Logs the refusal."""
    now = now or timezone.now()
    _warn_if_unpriced(now)
    spent, cap = spent_today(now), daily_cap()
    if spent >= cap:
        logger.warning("Interview turn refused: daily cap reached (spent %s of %s USD).", spent, cap)
        return True
    return False


class Interviewer:
    def __init__(self, service, checkpointer, make_call_model):
        self.service = service
        self.checkpointer = checkpointer
        # Called as make_call_model(system=, tool_defs=), like llm.make_call_model(client, ...).
        self.make_call_model = make_call_model

    def graph_for(self, session):
        call_model = self.make_call_model(system=build_system_prompt(session), tool_defs=tools.definitions())
        return build_graph(call_model, checkpointer=self.checkpointer, run_tool=tools.make_run_tool(session))

    def stream(self, session, text, language, references=()):
        """Start the session's turn; returns the TurnStream. Raises TurnRejected when busy."""
        context = {"route": ROUTE, "entity": None, "language": language}
        return self.service.stream(session.thread_id, text, context, references, graph=self.graph_for(session))


_interviewer = None
_lock = threading.Lock()


def get_interviewer():
    """The process-wide interviewer, built once. Raises llm.LLMNotConfigured without a key."""
    global _interviewer
    with _lock:
        if _interviewer is not None:
            return _interviewer
    client = llm.get_client()
    checkpointer = assistant_service.get_checkpointer()
    with _lock:
        if _interviewer is None:
            service = ChatService(
                None,
                leases=SqliteLeases(Path(settings.ASSISTANT_DB_PATH), ttl=LEASE_SECONDS),
                max_user_turns=MAX_USER_TURNS,
                record_usage=assistant_service.usage_recorder(),
                slots=assistant_service.TURN_SLOTS,
            )
            _interviewer = Interviewer(service, checkpointer, functools.partial(llm.make_call_model, client))
        return _interviewer


def reset_interviewer():
    global _interviewer
    with _lock:
        _interviewer = None


# Built from the assistant's checkpointer: rebuilt whenever that one is.
assistant_service.on_reset(reset_interviewer)
