#!/usr/bin/env bash
# List recent IVCS callback submissions from Supabase (service role — run locally, never in the browser).
set -euo pipefail

if [[ -z "${SUPABASE_URL:-}" || -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
  echo "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (A1 Strategic project srxlvmzmujkqmrnazykf)." >&2
  exit 1
fi

LIMIT="${1:-50}"
BASE="${SUPABASE_URL%/}"

curl -sS "${BASE}/rest/v1/ivcs_callback_submissions?select=id,created_at,name,phone,page,form_location,email_status,email_error&order=created_at.desc&limit=${LIMIT}" \
  -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}" \
  -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" \
  | python3 -m json.tool