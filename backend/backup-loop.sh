#!/bin/sh
# Runs backup_db and backup_media once at start, then every BACKUP_INTERVAL_SECONDS (default 24h).
# Used by the `backup` service in docker-compose.yml. It skips docker-entrypoint.sh on
# purpose: the database volume is mounted read-only here, so no migrate or fixtures.
set -u

interval="${BACKUP_INTERVAL_SECONDS:-86400}"

while true; do
    echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') Starting backup of ${SQLITE_PATH:-/data/db.sqlite3} into ${BACKUP_DIR:-?}"
    # Independent copies: one failing must not cost the other a whole day.
    status=0
    python manage.py backup_db || status=1
    python manage.py backup_media || status=1
    if [ "$status" -eq 0 ]; then
        echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') Backup OK, next run in ${interval}s"
    else
        echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') ERROR: backup failed (see above), retrying in ${interval}s"
    fi
    sleep "$interval"
done
