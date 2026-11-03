"""Thread leases: one running turn per chat thread, also across gunicorn workers."""

import threading

import pytest

from assistant.leases import InMemoryLeases, SqliteLeases


@pytest.fixture(params=["memory", "sqlite"])
def make_leases(request, tmp_path):
    def _make(ttl=60.0):
        if request.param == "memory":
            return InMemoryLeases(ttl=ttl)
        return SqliteLeases(tmp_path / "assistant.sqlite3", ttl=ttl)

    return _make


def test_one_holder_per_thread(make_leases):
    leases = make_leases()
    token = leases.acquire("t1")
    assert token
    assert leases.acquire("t1") is None
    assert leases.acquire("t2")


def test_release_frees_the_thread(make_leases):
    leases = make_leases()
    token = leases.acquire("t1")
    leases.release("t1", token)
    assert leases.acquire("t1")


def test_release_with_another_token_keeps_the_holder(make_leases):
    leases = make_leases()
    assert leases.acquire("t1")
    leases.release("t1", "someone-else")
    assert leases.acquire("t1") is None


def test_expired_lease_can_be_taken_over(make_leases):
    leases = make_leases(ttl=0.0)
    assert leases.acquire("t1")
    assert leases.acquire("t1")


def test_sqlite_leases_are_shared_between_processes(tmp_path):
    path = tmp_path / "assistant.sqlite3"
    worker_a, worker_b = SqliteLeases(path), SqliteLeases(path)
    token = worker_a.acquire("t1")
    assert worker_b.acquire("t1") is None
    worker_a.release("t1", token)
    assert worker_b.acquire("t1")


def test_concurrent_acquires_have_a_single_winner(make_leases):
    leases = make_leases()
    results = []
    barrier = threading.Barrier(8)

    def contend():
        barrier.wait()
        results.append(leases.acquire("t1"))

    threads = [threading.Thread(target=contend) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len([r for r in results if r]) == 1
