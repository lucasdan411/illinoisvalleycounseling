# Illinois Valley Counseling — repository

This repo holds the **Illinois Valley Counseling Services** practice website (in [`website/`](website/)), pitch/strategy assets at the root, and deploy notes in [`DEPLOY.md`](DEPLOY.md).

## Callback form backup (Supabase + Pages Function)

Visitor callback forms post to **`POST /api/callback`** on the same origin. A [Cloudflare Pages Function](website/functions/api/callback.js):

1. Validates **name** and **phone**, honeypot spam check, and **rate limits** (10 submissions per hour per hashed client IP).
2. **Inserts a row in Supabase** (`public.ivcs_callback_submissions`, A1 Strategic project `srxlvmzmujkqmrnazykf`) using the **service role** before sending email.
3. Forwards notification to **FormSubmit** from the server with `Origin` / `Referer` set to `https://illinoisvalleycounseling.com` (two attempts, 750ms apart).
4. Redirects to **`/thank-you#callback-success`** when either storage or email succeeds. Rows are flagged `email_status = failed` if email fails after retries.

If **storage fails**, email is still attempted. If **both** fail, the visitor sees a friendly error page.

There is **no public read API**. List rows with the script below or Supabase SQL (service role / dashboard).

### Cloudflare Pages environment variables

Set in **Workers & Pages → illinois-valley-counseling → Settings → Environment variables** (production and preview):

| Name | Required | Description |
|------|----------|-------------|
| `SUPABASE_URL` | yes | Project API URL, e.g. `https://srxlvmzmujkqmrnazykf.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Service role secret (never expose to the browser) |
| `NOTIFY_EMAIL` | no | Defaults to `ivcounselingservices@gmail.com` |
| `SITE_ORIGIN` | no | Defaults to `https://illinoisvalleycounseling.com` (FormSubmit headers) |
| `IP_HASH_SALT` | no | Optional salt for `client_ip_hash` rate limiting |

### Supabase migration

Apply [`supabase/migrations/20261231000000_ivcs_callback_submissions.sql`](supabase/migrations/20261231000000_ivcs_callback_submissions.sql) on project **srxlvmzmujkqmrnazykf**. The table has **RLS enabled with no policies** (only `service_role` can read/write).

### Deploy to production

Direct upload (not Git-connected). After merging to `gh-pages`:

```bash
cd website && wrangler pages deploy . \
  --project-name=illinois-valley-counseling \
  --branch=gh-pages \
  --commit-hash="$(git rev-parse HEAD)"
```

Run `wrangler pages dev` from **`website/`** so Pages Functions under `website/functions/` load.

### List stored submissions

```bash
export SUPABASE_URL="https://srxlvmzmujkqmrnazykf.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="…"
./website/scripts/list-callback-submissions.sh 50
```

Or in the Supabase SQL editor (service role):

```sql
SELECT id, created_at, name, phone, page, form_location, email_status, email_error
FROM public.ivcs_callback_submissions
ORDER BY created_at DESC
LIMIT 50;
```

### Email failure follow-up

Failed sends are logged in `email_error` with `email_status = failed`. There is no separate paging integration; monitor with the list query above or Supabase alerts. The function **retries FormSubmit once** automatically.

### Local test

```bash
cd website
npm install && npx playwright install chromium
npm run test:callback-form
```

For the real Pages Function locally, set secrets via `wrangler pages dev` env / `.dev.vars` (not committed):

```
SUPABASE_URL=https://srxlvmzmujkqmrnazykf.supabase.co
SUPABASE_SERVICE_ROLE_KEY=…
```

Then: `npx wrangler pages dev . --local`