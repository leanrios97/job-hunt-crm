#!/bin/sh
# Prepares the database, then runs the container command (gunicorn by default).
set -eu

# An existing volume keeps its old ownership: find out now, not on the first upload.
media_root="${DJANGO_MEDIA_ROOT:-}"
if [ -n "$media_root" ]; then
    if ! mkdir -p "$media_root" || [ ! -w "$media_root" ]; then
        echo "ERROR: the media folder ${media_root} is not writable." >&2
        exit 1
    fi
fi

# Snapshot the database before applying new migrations, so a bad migration can be rolled
# back by restoring the file. Only when migrations are pending (`migrate --check` fails),
# so routine restarts take no backup, and only when the database file already exists (a
# first start has nothing to save). With `set -e` a failed backup aborts the startup
# instead of migrating without a snapshot.
db_path="${SQLITE_PATH:-}"
if [ -n "$db_path" ] && [ -f "$db_path" ] && ! python manage.py migrate --check >/dev/null 2>&1; then
    echo "Pending migrations found: backing up ${db_path} before migrating."
    python manage.py backup_db \
        --backup-dir "${PRE_MIGRATE_BACKUP_DIR:-/backups/pre-migrate}" \
        --keep "${PRE_MIGRATE_BACKUP_KEEP:-5}"
fi

python manage.py migrate --noinput

# Index assistant threads that have no conversation row yet. Idempotent, and it never
# overwrites an edited title or link. Non-fatal: the app starts even if it fails.
python manage.py index_conversations || echo "WARNING: could not index the assistant conversations." >&2

# Seed only an empty database, so restarts never duplicate or overwrite user data.
if python manage.py shell -v 0 -c "import sys; from resume.models import Profile; sys.exit(0 if Profile.objects.exists() else 1)"; then
    echo "Profile already exists, skipping fixtures."
else
    echo "Empty database, creating the blank profile."
    python manage.py shell -v 0 -c "from resume.models import Profile; Profile.load()"
    # Demo data is opt-in: the Docker stack holds real data.
    if [ "${LOAD_DEMO:-0}" = "1" ]; then
        if [ "${DJANGO_ENV:-development}" = "production" ]; then
            echo "WARNING: LOAD_DEMO=1 with DJANGO_ENV=production, loading fictional demo data into the production database."
        fi
        echo "LOAD_DEMO=1, loading the demo fixture."
        python manage.py loaddata demo
    fi
fi

exec "$@"
