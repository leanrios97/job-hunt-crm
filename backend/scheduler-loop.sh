#!/bin/sh
# Runs `fetch_opportunities --if-due` every SCHEDULER_CHECK_SECONDS (default 1h). The
# command itself decides whether a run is due (daily search on in the preferences, no
# successful run in the last OPPORTUNITY_FETCH_INTERVAL_HOURS, and after a failed run at least
# an hour, or the Retry-After of a 429, has passed), so restarts never cause extra runs.
# Used by the `scheduler` service in docker-compose.yml. It skips docker-entrypoint.sh on
# purpose: the backend service applies migrations; this one only reads and writes rows.
set -u

interval="${SCHEDULER_CHECK_SECONDS:-3600}"

while true; do
    if python manage.py fetch_opportunities --if-due; then
        echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') Opportunities check done, next in ${interval}s"
    else
        echo "$(date -u '+%Y-%m-%dT%H:%M:%SZ') ERROR: opportunities check failed (see above), retrying in ${interval}s"
    fi
    sleep "$interval"
done
