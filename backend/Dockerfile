FROM python:3.12-slim

# uv binary from the official image, pinned to the version used locally.
COPY --from=ghcr.io/astral-sh/uv:0.11.6 /uv /uvx /bin/

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/app/.venv \
    PATH="/app/.venv/bin:$PATH" \
    DJANGO_STATIC_ROOT=/app/staticfiles \
    SQLITE_PATH=/data/db.sqlite3

WORKDIR /app

# Install dependencies first so this layer is cached across code changes.
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . .

RUN DJANGO_DEBUG=0 python manage.py collectstatic --noinput \
    && chmod +x docker-entrypoint.sh \
    && useradd --system --uid 10001 --no-create-home app \
    && mkdir -p /data \
    && chown app /data

USER app

EXPOSE 8000

ENTRYPOINT ["./docker-entrypoint.sh"]
# gthread: a streaming assistant reply occupies one thread (up to the 240s turn deadline)
# while the worker's other threads serve the rest of the app. With gthread, --timeout
# only restarts a worker whose main loop stops responding; it does not cap how long a
# request may take. The assistant caps itself (2 concurrent turns per worker).
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "2", "--worker-class", "gthread", "--threads", "4", "--timeout", "120", "--access-logfile", "-", "--no-control-socket"]
