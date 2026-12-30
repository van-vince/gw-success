#!/usr/bin/env bash
# Sends a one-row snapshot to the deployed sheet-sync function.
# Usage: SUPABASE_URL=https://<ref>.supabase.co SHEET_SYNC_SECRET=... \
#        scripts/google-sheets/test-sync.sh "2026-12-29" driver@example.com
set -euo pipefail

: "${SUPABASE_URL:?Set SUPABASE_URL}"
: "${SHEET_SYNC_SECRET:?Set SHEET_SYNC_SECRET}"
upload_date="${1:?Usage: test-sync.sh YYYY-MM-DD driver@example.com}"
driver_email="${2:?Usage: test-sync.sh YYYY-MM-DD driver@example.com}"

payload=$(cat <<JSON
{
  "upload_date": "${upload_date}",
  "file_name": "test-sync.sh",
  "rows": [
    {
      "driver_email": "${driver_email}",
      "total_earnings": 1000, "earnings_per_hr": 25, "cash_collected": 400,
      "trips_per_hr": 2.5, "hours_online": 40, "hours_on_trip": 30,
      "hours_on_job": 35, "trips_taken": 100,
      "acceptance_rate": 90, "cancellation_rate": 3
    }
  ]
}
JSON
)

curl --silent --show-error --write-out '\nHTTP %{http_code}\n' \
  --request POST "${SUPABASE_URL}/functions/v1/sheet-sync" \
  --header "x-sync-secret: ${SHEET_SYNC_SECRET}" \
  --header "Content-Type: application/json" \
  --data "${payload}"
