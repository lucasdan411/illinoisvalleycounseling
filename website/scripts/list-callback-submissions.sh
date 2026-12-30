#!/usr/bin/env bash
# List recent callback form submissions stored in D1 (requires wrangler + Cloudflare access).
set -euo pipefail
DB_NAME="${IVCS_D1_DATABASE:-ivcs-callback-leads}"
LIMIT="${1:-50}"

wrangler d1 execute "$DB_NAME" --remote --command \
  "SELECT id, created_at, name, phone, page, form_location, email_status, email_error FROM callback_submissions ORDER BY id DESC LIMIT ${LIMIT};"