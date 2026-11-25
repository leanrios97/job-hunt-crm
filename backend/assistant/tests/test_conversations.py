"""Conversation index: upsert on each turn, default titles, auto-links, the REST API
(list, retrieve with the history, rename and links, delete) and the backfill command."""

import datetime as dt
import sqlite3
import uuid
from pathlib import Path

import pytest
from django.conf import settings
from django.core.management import CommandError, call_command
from django.utils import timezone
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.sqlite import SqliteSaver

from assistant import attachments, conversations, errors, history, views
from assistant.conversations import TITLE_LENGTH, default_title
from assistant.graph import build_graph
from assistant.leases import InMemoryLeases, SqliteLeases
from assistant.llm import ModelTurn
from assistant.models import TITLE_MAX_LENGTH, Conversation
from assistant.service import KEEPALIVE, ChatService, TurnRejected, build_user_message
from assistant.tests.test_errors import FRONTEND_SRC
from assistant.tools import ToolOutcome

pytestmark = pytest.mark.django_db

CHAT_URL = "/api/assistant/chat/"
URL = "/api/assistant/conversations/"
TODAY = dt.date(2026, 11, 3)
NO_ENTITY = {"route": "/", "entity": None, "language": "en"}
# transaction=True: the conversation row is written by the turn's worker thread, which
# only sees committed rows. serialized_rollback=True: see test_views.test_write_through_the_real_tools.
WORKER_THREAD_DB = pytest.mark.django_db(transaction=True, serialized_rollback=True)


def detail_url(thread_id):
    return f"{URL}{thread_id}/"


def page(type_, id_):
    return {"route": f"/{type_}s/{id_}", "entity": {"type": type_, "id": id_}, "language": "es"}


@pytest.fixture
def assistant_db(settings, tmp_path):
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    return settings.ASSISTANT_DB_PATH


def scripted(*turns):
    turns = list(turns)

    def call_model(messages, on_text, allow_tools=True):
        turn = turns.pop(0)
        for block in turn.content:
            if block["type"] == "text":
                on_text(block["text"])
        return turn

    return call_model


def answer(text):
    return ModelTurn([{"type": "text", "text": text}], "end_turn")


def write_thread(path, thread_id, exchanges):
    """Runs (user text, context, model turns, references) exchanges into the checkpointer at `path`."""
    conn = sqlite3.connect(path, check_same_thread=False)
    try:
        saver = SqliteSaver(conn)
        for text, context, turns, references in exchanges:
            graph = build_graph(
                scripted(*turns),
                checkpointer=saver,
                run_tool=lambda name, arguments: ToolOutcome('{"ok": true}'),
            )
            config = {"configurable": {"thread_id": thread_id}}
            history = graph.get_state(config).values.get("messages", [])
            message = build_user_message(history, text, context, TODAY, references)
            graph.invoke({"messages": [message], "steps": 0}, config)
    finally:
        conn.close()


def checkpoint_rows(path, thread_id):
    conn = sqlite3.connect(path)
    try:
        return sum(
            conn.execute(f"SELECT COUNT(*) FROM {table} WHERE thread_id = ?", (thread_id,)).fetchone()[0]
            for table in ("checkpoints", "writes")
        )
    finally:
        conn.close()


def chat_body(thread_id, message="Hello", context=NO_ENTITY):
    return {"thread_id": thread_id, "message": message, "context": context}


def chat_service(*replies, checkpointer=None, **kwargs):
    """A ChatService with a scripted model that indexes its turns like the real one."""
    kwargs.setdefault("index_turn", conversations.record_turn)
    kwargs.setdefault("leases", InMemoryLeases(ttl=60))
    graph = build_graph(scripted(*[answer(r) for r in replies]), checkpointer=checkpointer or InMemorySaver())
    return ChatService(graph, **kwargs)


@pytest.fixture
def use_chat(monkeypatch):
    """The chat view with a scripted model on an in-memory checkpointer."""

    def _use(*replies, **kwargs):
        service = chat_service(*replies, **kwargs)
        monkeypatch.setattr(views, "get_service", lambda: service)
        return service

    return _use


def send(api, thread_id, message="Hello", context=NO_ENTITY):
    response = api.post(CHAT_URL, chat_body(thread_id, message, context), format="json")
    assert response.status_code == 200
    b"".join(response.streaming_content)  # run the turn to the end
    return response


def conversation(**kwargs):
    kwargs.setdefault("thread_id", str(uuid.uuid4()))
    kwargs.setdefault("title", "A conversation")
    return Conversation.objects.create(**kwargs)


# --- Default title ----------------------------------------------------------


def test_default_title_is_the_first_message():
    assert default_title("  How is   my\npipeline doing?  ") == "How is my pipeline doing?"


def test_default_title_is_truncated():
    title = default_title("word " * 40)
    assert len(title) <= TITLE_LENGTH
    assert title.endswith("…")


def test_default_title_without_text_uses_the_first_file():
    assert default_title("", [{"name": "cv.pdf"}, {"name": "photo.png"}]) == "cv.pdf"


# --- Upsert on each turn ----------------------------------------------------


@WORKER_THREAD_DB
def test_first_turn_creates_the_conversation(api, use_chat):
    use_chat("Hi!")
    thread_id = str(uuid.uuid4())
    send(api, thread_id, "What should I do today?")
    row = Conversation.objects.get(thread_id=thread_id)
    assert row.title == "What should I do today?"
    assert row.last_message_at is not None
    assert (row.application, row.company, row.contact) == (None, None, None)


@WORKER_THREAD_DB
def test_next_turns_bump_the_activity_and_keep_the_title(api, use_chat):
    use_chat("One", "Two")
    thread_id = str(uuid.uuid4())
    send(api, thread_id, "First question")
    first = Conversation.objects.get(thread_id=thread_id)
    Conversation.objects.filter(pk=first.pk).update(title="Renamed", last_message_at=first.last_message_at - dt.timedelta(hours=1))
    send(api, thread_id, "Second question")
    row = Conversation.objects.get(thread_id=thread_id)
    assert Conversation.objects.count() == 1
    assert row.title == "Renamed"
    assert row.last_message_at > first.last_message_at - dt.timedelta(hours=1)


def test_rejected_turn_creates_nothing(api, monkeypatch):
    class Busy:
        def stream(self, *args):
            raise TurnRejected(errors.BUSY, 409, "busy")

    monkeypatch.setattr(views, "get_service", lambda: Busy())
    response = api.post(CHAT_URL, chat_body(str(uuid.uuid4())), format="json")
    assert response.status_code == 409
    assert not Conversation.objects.exists()


def test_index_failure_does_not_break_the_turn(api, use_chat, caplog):
    def boom(*args, **kwargs):
        raise RuntimeError("db down")

    use_chat("Still answering", index_turn=boom)
    thread_id = str(uuid.uuid4())
    response = api.post(CHAT_URL, chat_body(thread_id), format="json")
    assert response.status_code == 200
    body = b"".join(response.streaming_content)
    assert b"Still answering" in body
    assert b"event: error" not in body
    assert f"Could not index the assistant conversation (thread {thread_id})" in caplog.text


def turn(service, thread_id, text="Hello", context=NO_ENTITY):
    stream = service.stream(thread_id, text, context, [])
    events = [e for e in stream if e is not KEEPALIVE]
    stream.worker.join(5)
    return events


@WORKER_THREAD_DB
def test_a_turn_rejected_before_its_checkpoint_creates_no_row():
    events = turn(chat_service("unused", max_user_turns=0), str(uuid.uuid4()))
    assert events[0]["code"] == errors.THREAD_TOO_LONG
    assert not Conversation.objects.exists()


@WORKER_THREAD_DB
def test_files_over_the_budget_create_no_row(monkeypatch):
    monkeypatch.setattr(attachments, "over_budget", lambda messages: True)
    events = turn(chat_service("unused"), str(uuid.uuid4()))
    assert events[0]["code"] == errors.ATTACHMENTS_TOO_LARGE
    assert not Conversation.objects.exists()


@WORKER_THREAD_DB
def test_a_failed_file_claim_creates_no_row(monkeypatch):
    def invalid(references):
        raise attachments.Invalid("gone")

    monkeypatch.setattr(attachments, "claim", invalid)
    events = turn(chat_service("unused"), str(uuid.uuid4()))
    assert events[0]["code"] == errors.ATTACHMENT_INVALID
    assert not Conversation.objects.exists()


@WORKER_THREAD_DB
def test_the_row_is_written_after_the_checkpoint_while_the_lease_is_held():
    leases = InMemoryLeases(ttl=60)
    seen = []
    chat = None

    def index(thread_id, *args, **kwargs):
        config = {"configurable": {"thread_id": thread_id}}
        saved = len(chat.graph.get_state(config).values.get("messages", []))
        seen.append({"saved": saved, "lease_free": leases.acquire(thread_id) is not None})

    chat = chat_service("Hi", leases=leases, index_turn=index)
    turn(chat, "t1")
    assert seen == [{"saved": 1, "lease_free": False}]


@WORKER_THREAD_DB
def test_a_model_error_after_the_checkpoint_still_indexes_the_thread():
    def broken(messages, on_text, allow_tools=True):
        raise RuntimeError("model down")

    chat = ChatService(
        build_graph(broken, checkpointer=InMemorySaver()),
        leases=InMemoryLeases(ttl=60),
        index_turn=conversations.record_turn,
    )
    thread_id = str(uuid.uuid4())
    events = turn(chat, thread_id, "Kept question")
    assert events[0]["code"] == errors.INTERNAL
    # The question is in the history, so the conversation is real and listed.
    assert Conversation.objects.get(thread_id=thread_id).title == "Kept question"


@WORKER_THREAD_DB
def test_a_thread_from_before_the_index_takes_its_title_from_its_first_turn(make_company):
    company = make_company()
    saver = InMemorySaver()
    thread_id = str(uuid.uuid4())
    legacy = chat_service("Old answer", checkpointer=saver, index_turn=None)
    turn(legacy, thread_id, "Old question", page("company", company.id))
    before = timezone.now()
    assert not Conversation.objects.exists()

    turn(chat_service("New answer", checkpointer=saver), thread_id, "Newer question")
    row = Conversation.objects.get(thread_id=thread_id)
    assert row.title == "Old question"
    assert row.company == company
    assert row.created_at <= before
    assert row.last_message_at >= before


def test_get_service_indexes_its_turns(tmp_path, monkeypatch, settings):
    from assistant import service as service_module

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    settings.ASSISTANT_DB_PATH = tmp_path / "assistant.sqlite3"
    service_module.reset_service()
    try:
        assert service_module.get_service().index_turn is conversations.record_turn
    finally:
        service_module.reset_service()


def test_the_title_length_matches_the_frontend():
    source = (FRONTEND_SRC / "modules/conversations/model/constants.ts").read_text(encoding="utf-8")
    assert f"TITLE_MAX_LENGTH = {TITLE_MAX_LENGTH}\n" in source


# --- Auto-link from the page context ----------------------------------------


@WORKER_THREAD_DB
def test_started_on_an_application_links_it_and_its_company(api, use_chat, make_application):
    application = make_application()
    use_chat("Ok")
    thread_id = str(uuid.uuid4())
    send(api, thread_id, context=page("application", application.id))
    row = Conversation.objects.get(thread_id=thread_id)
    assert row.application == application
    assert row.company == application.company


@WORKER_THREAD_DB
def test_started_on_a_company_or_contact_links_it(api, use_chat, make_company, make_contact):
    company = make_company()
    contact = make_contact(company=company)
    use_chat("Ok", "Ok")
    on_company, on_contact = str(uuid.uuid4()), str(uuid.uuid4())
    send(api, on_company, context=page("company", company.id))
    send(api, on_contact, context=page("contact", contact.id))
    assert Conversation.objects.get(thread_id=on_company).company == company
    linked = Conversation.objects.get(thread_id=on_contact)
    assert linked.contact == contact
    assert linked.company == company


@WORKER_THREAD_DB
def test_unknown_or_unlinkable_entities_are_ignored(api, use_chat):
    use_chat("Ok", "Ok")
    missing, prospect = str(uuid.uuid4()), str(uuid.uuid4())
    send(api, missing, context=page("application", 999))
    send(api, prospect, context=page("prospect", 1))
    for thread_id in (missing, prospect):
        row = Conversation.objects.get(thread_id=thread_id)
        assert (row.application, row.company, row.contact) == (None, None, None)


@WORKER_THREAD_DB
def test_links_are_only_set_when_the_conversation_starts(api, use_chat, make_company):
    company = make_company()
    use_chat("Ok", "Ok")
    thread_id = str(uuid.uuid4())
    send(api, thread_id)
    send(api, thread_id, context=page("company", company.id))
    assert Conversation.objects.get(thread_id=thread_id).company is None


# --- List -------------------------------------------------------------------


def test_list_is_ordered_by_last_activity(api):
    now = timezone.now()
    old = conversation(title="Old", last_message_at=now - dt.timedelta(days=2))
    new = conversation(title="New", last_message_at=now)
    mid = conversation(title="Mid", last_message_at=now - dt.timedelta(days=1))
    response = api.get(URL)
    assert response.status_code == 200
    assert [c["title"] for c in response.json()["results"]] == [new.title, mid.title, old.title]


def test_list_shows_links_with_labels(api, make_application, make_contact):
    application = make_application(position_title="Backend Dev")
    contact = make_contact(full_name="Ana Pérez")
    row = conversation(application=application, company=application.company, contact=contact)
    item = api.get(URL).json()["results"][0]
    assert item["thread_id"] == row.thread_id
    assert item["application"] == application.id
    assert item["application_label"] == f"Backend Dev @ {application.company.name}"
    assert item["company"] == application.company.id
    assert item["company_name"] == application.company.name
    assert item["contact"] == contact.id
    assert item["contact_name"] == "Ana Pérez"
    assert "messages" not in item


def test_list_filters_by_linked_entity(api, make_application, make_contact):
    application = make_application()
    contact = make_contact()
    with_app = conversation(title="App", application=application)
    with_company = conversation(title="Company", company=application.company)
    with_contact = conversation(title="Contact", contact=contact)
    conversation(title="Nothing")

    def titles(query):
        return {c["title"] for c in api.get(URL, query).json()["results"]}

    assert titles({"application": application.id}) == {with_app.title}
    assert titles({"company": application.company.id}) == {with_company.title}
    assert titles({"contact": contact.id}) == {with_contact.title}


def test_list_searches_titles(api):
    conversation(title="Salary negotiation tips")
    conversation(title="Interview prep")
    results = api.get(URL, {"search": "salary"}).json()["results"]
    assert [c["title"] for c in results] == ["Salary negotiation tips"]


def test_conversations_cannot_be_created_through_the_api(api):
    response = api.post(URL, {"thread_id": str(uuid.uuid4()), "title": "x"}, format="json")
    assert response.status_code == 405


# --- Retrieve with the history ----------------------------------------------


def test_retrieve_renders_only_user_and_assistant_text(api, assistant_db):
    thread_id = str(uuid.uuid4())
    ref = {"type": "attachment_ref", "id": 7, "name": "cv.pdf", "path": "a/b.pdf", "media_type": "application/pdf", "size": 10}
    tool_turn = ModelTurn(
        [
            {"type": "thinking", "thinking": "secret plan", "signature": "s"},
            {"type": "text", "text": "Let me check."},
            {"type": "tool_use", "id": "t1", "name": "search_applications", "input": {"q": "x"}},
        ],
        "tool_use",
    )
    write_thread(
        assistant_db,
        thread_id,
        [
            ("How many applications?", page("application", 3), [tool_turn, answer("You have 3.")], [ref]),
            ("Thanks", NO_ENTITY, [answer("You're welcome.")], []),
        ],
    )
    conversation(thread_id=thread_id)
    response = api.get(detail_url(thread_id))
    assert response.status_code == 200
    assert response.json()["messages"] == [
        {"role": "user", "text": "How many applications?", "attachments": [{"id": 7, "name": "cv.pdf", "media_type": "application/pdf"}]},
        {"role": "assistant", "text": "Let me check.\n\nYou have 3.", "attachments": []},
        {"role": "user", "text": "Thanks", "attachments": []},
        {"role": "assistant", "text": "You're welcome.", "attachments": []},
    ]
    assert "secret plan" not in response.content.decode()
    assert "search_applications" not in response.content.decode()


def test_retrieve_says_whether_the_thread_has_a_history(api, assistant_db):
    kept, empty = str(uuid.uuid4()), str(uuid.uuid4())
    write_thread(assistant_db, kept, [("hi", NO_ENTITY, [answer("hello")], [])])
    conversation(thread_id=kept)
    conversation(thread_id=empty)
    assert api.get(detail_url(kept)).json()["has_history"] is True
    response = api.get(detail_url(empty))
    assert response.status_code == 200
    assert response.json()["messages"] == []
    assert response.json()["has_history"] is False


def test_retrieve_unknown_thread_is_404(api, assistant_db):
    assert api.get(detail_url(uuid.uuid4())).status_code == 404


# --- Rename and links -------------------------------------------------------


def test_rename(api):
    row = conversation()
    response = api.patch(detail_url(row.thread_id), {"title": "  Offer at Acme  "}, format="json")
    assert response.status_code == 200
    assert response.json()["title"] == "Offer at Acme"
    assert Conversation.objects.get(pk=row.pk).title == "Offer at Acme"


@pytest.mark.parametrize("title", ["", "   ", "x" * 121])
def test_invalid_titles_are_rejected(api, title):
    row = conversation(title="Keep me")
    response = api.patch(detail_url(row.thread_id), {"title": title}, format="json")
    assert response.status_code == 400
    assert "title" in response.json()
    assert Conversation.objects.get(pk=row.pk).title == "Keep me"


def test_edit_and_clear_links(api, make_application, make_contact):
    application = make_application()
    contact = make_contact()
    row = conversation(contact=contact)
    response = api.patch(
        detail_url(row.thread_id),
        {"application": application.id, "company": application.company.id, "contact": None},
        format="json",
    )
    assert response.status_code == 200
    row.refresh_from_db()
    assert (row.application, row.company, row.contact) == (application, application.company, None)


def test_an_application_brings_its_company(api, make_application):
    application = make_application()
    for data in ({"application": application.id}, {"application": application.id, "company": None}):
        row = conversation()
        response = api.patch(detail_url(row.thread_id), data, format="json")
        assert response.status_code == 200
        assert response.json()["company"] == application.company.id
        row.refresh_from_db()
        assert row.company == application.company


def test_a_company_other_than_the_applications_is_rejected(api, make_application, make_company):
    application = make_application()
    other = make_company()
    row = conversation()
    response = api.patch(
        detail_url(row.thread_id), {"application": application.id, "company": other.id}, format="json"
    )
    assert response.status_code == 400
    assert "company" in response.json()
    row.refresh_from_db()
    assert (row.application, row.company) == (None, None)


def test_changing_only_the_company_must_match_the_linked_application(api, make_application, make_company):
    application = make_application()
    row = conversation(application=application, company=application.company)
    response = api.patch(detail_url(row.thread_id), {"company": make_company().id}, format="json")
    assert response.status_code == 400
    assert "company" in response.json()


def test_a_rename_leaves_the_links_alone(api, make_application, make_company):
    application = make_application()
    other = make_company()
    row = conversation(application=application, company=other)  # inconsistent, from before the rule
    assert api.patch(detail_url(row.thread_id), {"title": "New"}, format="json").status_code == 200
    row.refresh_from_db()
    assert row.company == other


def test_unknown_link_is_rejected(api):
    row = conversation()
    response = api.patch(detail_url(row.thread_id), {"application": 999}, format="json")
    assert response.status_code == 400
    assert "application" in response.json()


def test_thread_id_is_read_only(api):
    row = conversation()
    api.patch(detail_url(row.thread_id), {"thread_id": "other"}, format="json")
    assert Conversation.objects.get(pk=row.pk).thread_id == row.thread_id


def test_deleting_a_linked_record_keeps_the_conversation(make_company):
    company = make_company()
    row = conversation(company=company)
    company.delete()
    row.refresh_from_db()
    assert row.company is None


# --- Delete -----------------------------------------------------------------


def test_delete_removes_the_row_and_its_checkpoints(api, assistant_db):
    doomed, kept = str(uuid.uuid4()), str(uuid.uuid4())
    for thread_id in (doomed, kept):
        write_thread(assistant_db, thread_id, [("hi", NO_ENTITY, [answer("hello")], [])])
        conversation(thread_id=thread_id)
    assert checkpoint_rows(assistant_db, doomed) > 0
    response = api.delete(detail_url(doomed))
    assert response.status_code == 204
    assert not Conversation.objects.filter(thread_id=doomed).exists()
    assert checkpoint_rows(assistant_db, doomed) == 0
    assert checkpoint_rows(assistant_db, kept) > 0
    assert Conversation.objects.filter(thread_id=kept).exists()


def test_delete_refuses_a_thread_with_a_running_turn(api, assistant_db):
    thread_id = str(uuid.uuid4())
    write_thread(assistant_db, thread_id, [("hi", NO_ENTITY, [answer("hello")], [])])
    conversation(thread_id=thread_id)
    assert SqliteLeases(assistant_db, ttl=60).acquire(thread_id)
    response = api.delete(detail_url(thread_id))
    assert response.status_code == 409
    assert Conversation.objects.filter(thread_id=thread_id).exists()
    assert checkpoint_rows(assistant_db, thread_id) > 0


def test_delete_on_a_locked_lease_table_is_busy(api, assistant_db, monkeypatch):
    row = conversation()

    def locked(self, thread_id):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(SqliteLeases, "acquire", locked)
    response = api.delete(detail_url(row.thread_id))
    assert response.status_code == 409
    assert response.json()["code"] == errors.BUSY
    assert Conversation.objects.filter(pk=row.pk).exists()


def test_a_failed_release_does_not_undo_a_delete(api, assistant_db, monkeypatch, caplog):
    row = conversation()

    def broken(self, thread_id, token):
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(SqliteLeases, "release", broken)
    assert api.delete(detail_url(row.thread_id)).status_code == 204
    assert not Conversation.objects.filter(pk=row.pk).exists()
    assert f"Could not release the delete lease (thread {row.thread_id})" in caplog.text


def test_a_failed_checkpoint_delete_keeps_the_row(api, assistant_db, monkeypatch):
    thread_id = str(uuid.uuid4())
    write_thread(assistant_db, thread_id, [("hi", NO_ENTITY, [answer("hello")], [])])
    conversation(thread_id=thread_id)

    def broken(saver, thread_id):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(history, "delete", broken)
    api.raise_request_exception = False
    assert api.delete(detail_url(thread_id)).status_code == 500
    # Nothing is half gone: the row is still listed and its history still opens.
    assert Conversation.objects.filter(thread_id=thread_id).exists()
    assert checkpoint_rows(assistant_db, thread_id) > 0
    assert SqliteLeases(assistant_db, ttl=60).acquire(thread_id)


def test_delete_releases_its_lease(api, assistant_db):
    row = conversation()
    assert api.delete(detail_url(row.thread_id)).status_code == 204
    assert SqliteLeases(assistant_db, ttl=60).acquire(row.thread_id)


# --- Backfill ---------------------------------------------------------------


def test_backfill_indexes_existing_threads(assistant_db, make_application):
    application = make_application()
    plain, linked = str(uuid.uuid4()), str(uuid.uuid4())
    write_thread(assistant_db, plain, [("Tips for my CV", NO_ENTITY, [answer("Sure")], [])])
    write_thread(
        assistant_db,
        linked,
        [
            ("Follow up on this one", page("application", application.id), [answer("Ok")], []),
            ("And later", NO_ENTITY, [answer("Ok")], []),
        ],
    )
    call_command("index_conversations")
    assert Conversation.objects.get(thread_id=plain).title == "Tips for my CV"
    row = Conversation.objects.get(thread_id=linked)
    assert row.title == "Follow up on this one"
    assert row.application == application
    assert row.company == application.company
    assert row.created_at <= row.last_message_at
    assert (timezone.now() - row.last_message_at) < dt.timedelta(minutes=5)


def test_backfill_is_idempotent_and_keeps_edits(assistant_db):
    thread_id = str(uuid.uuid4())
    write_thread(assistant_db, thread_id, [("Hello", NO_ENTITY, [answer("Hi")], [])])
    call_command("index_conversations")
    Conversation.objects.filter(thread_id=thread_id).update(title="Mine")
    call_command("index_conversations")
    assert Conversation.objects.count() == 1
    assert Conversation.objects.get(thread_id=thread_id).title == "Mine"


def test_backfill_goes_on_after_a_broken_thread_and_fails_at_the_end(assistant_db, monkeypatch, capsys, caplog):
    good, bad = str(uuid.uuid4()), str(uuid.uuid4())
    for thread_id in (good, bad):
        write_thread(assistant_db, thread_id, [("Hello", NO_ENTITY, [answer("Hi")], [])])
    read = history.messages

    def flaky(saver, thread_id):
        if thread_id == bad:
            raise ValueError("corrupt checkpoint")
        return read(saver, thread_id)

    monkeypatch.setattr(history, "messages", flaky)
    with pytest.raises(CommandError, match="1 thread"):
        call_command("index_conversations")
    assert Conversation.objects.filter(thread_id=good).exists()
    assert not Conversation.objects.filter(thread_id=bad).exists()
    assert "1 failed" in capsys.readouterr().out
    assert bad in caplog.text


def test_the_container_indexes_conversations_after_migrating():
    script = (Path(settings.BASE_DIR) / "docker-entrypoint.sh").read_text(encoding="utf-8")
    migrate = script.index("manage.py migrate --noinput")
    index = script.index("manage.py index_conversations")
    assert migrate < index
    # Non-fatal: a failed backfill must not keep the app from starting.
    line = script[index:].splitlines()[0]
    assert line.endswith('|| echo "WARNING: could not index the assistant conversations." >&2')


def test_backfill_without_a_checkpointer_db_does_nothing(assistant_db):
    call_command("index_conversations")
    assert not Conversation.objects.exists()


def test_backfill_skips_the_threads_of_other_agents(assistant_db):
    # Other agents on the same checkpointer key their threads "<origin>:<id>" (e.g. the
    # profile interviewer's "interview:<uuid>"): they are not assistant conversations.
    own, other = str(uuid.uuid4()), f"interview:{uuid.uuid4()}"
    for thread_id in (own, other):
        write_thread(assistant_db, thread_id, [("Hello", NO_ENTITY, [answer("Hi")], [])])
    call_command("index_conversations")
    assert list(Conversation.objects.values_list("thread_id", flat=True)) == [own]
