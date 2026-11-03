"""Leases that keep two turns from running on the same chat thread at once.

Two concurrent turns on one thread would interleave their messages in the checkpoint
and break the conversation. A lease is held for the whole turn and expires on its own
(ttl) if a process dies without releasing it. SqliteLeases lives in assistant.sqlite3,
so it also holds across gunicorn worker processes.
"""

import sqlite3
import threading
import time
import uuid

# Seconds a connection to assistant.sqlite3 waits for its write lock (shared with history.py).
SQLITE_TIMEOUT_SECONDS = 10.0


class InMemoryLeases:
    """Single-process leases (tests and tools that build a ChatService by hand)."""

    def __init__(self, ttl):
        self.ttl = ttl
        self._lock = threading.Lock()
        self._held = {}  # thread_id -> (token, expires_at)

    def acquire(self, thread_id):
        now = time.monotonic()
        with self._lock:
            held = self._held.get(thread_id)
            if held and held[1] > now:
                return None
            token = uuid.uuid4().hex
            self._held[thread_id] = (token, now + self.ttl)
            return token

    def release(self, thread_id, token):
        with self._lock:
            if self._held.get(thread_id, (None,))[0] == token:
                del self._held[thread_id]


class SqliteLeases:
    """Leases in a SQLite table, acquired atomically under a write lock (BEGIN IMMEDIATE).

    Wall-clock expiry, since the holder may be another process. Each call opens its own
    short-lived connection, so it is safe from any thread.
    """

    def __init__(self, path, ttl=300.0):
        self.path = str(path)
        self.ttl = ttl
        with self._connect() as conn:
            conn.execute(
                "CREATE TABLE IF NOT EXISTS assistant_thread_leases ("
                " thread_id TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at REAL NOT NULL)"
            )

    def _connect(self):
        # isolation_level=None: transactions are explicit (BEGIN IMMEDIATE below).
        conn = sqlite3.connect(self.path, timeout=SQLITE_TIMEOUT_SECONDS, isolation_level=None)
        return _Closing(conn)

    def acquire(self, thread_id):
        token = uuid.uuid4().hex
        now = time.time()
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            try:
                conn.execute(
                    "DELETE FROM assistant_thread_leases WHERE thread_id = ? AND expires_at <= ?",
                    (thread_id, now),
                )
                inserted = conn.execute(
                    "INSERT OR IGNORE INTO assistant_thread_leases VALUES (?, ?, ?)",
                    (thread_id, token, now + self.ttl),
                ).rowcount
                conn.execute("COMMIT")
            except BaseException:
                conn.execute("ROLLBACK")
                raise
        return token if inserted == 1 else None

    def release(self, thread_id, token):
        with self._connect() as conn:
            conn.execute(
                "DELETE FROM assistant_thread_leases WHERE thread_id = ? AND token = ?",
                (thread_id, token),
            )


class _Closing:
    """`with` that closes the connection (sqlite3's own context manager only commits)."""

    def __init__(self, conn):
        self.conn = conn

    def __enter__(self):
        return self.conn

    def __exit__(self, *exc):
        self.conn.close()
        return False
