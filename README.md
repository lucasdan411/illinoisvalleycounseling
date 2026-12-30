# Illinois Valley Counseling — repository

This repo holds the **Illinois Valley Counseling Services** practice website (in [`website/`](website/)), pitch/strategy assets at the root, and deploy notes in [`DEPLOY.md`](DEPLOY.md).

## Callback form backup (D1 + Pages Function)

Visitor callback forms post to **`POST /api/callback`** on the same origin. A [Cloudflare Pages Function](website/functions/api/callback.js):

1. Validates **name** and **phone** (and ignores spam via a honeypot field).
2. **Inserts a row in D1** before sending email.
3. Forwards the notification to **FormSubmit** from the server (classic endpoint, not browser AJAX) so the office still receives the same emails at `ivcounselingservices@gmail.com`.
4. Redirects the visitor to **`/thank-you#callback-success`** (even if email fails — the row is kept and `email_status` is set to `failed`).

There is **no public API** to read submissions. Staff list them with Wrangler (see below).

### Cloudflare resources

| Resource | Name / binding |
|----------|----------------|
| Pages project | `illinois-valley-counseling` |
| Publish directory | `website/` |
| D1 database | `ivcs-callback-leads` |
| Pages binding | `CALLBACK_DB` → that D1 database |
| Optional var | `NOTIFY_EMAIL` (defaults to `ivcounselingservices@gmail.com`) |

Create and bind once per account (replace `database_id` in [`wrangler.toml`](wrangler.toml) after creation):

```bash
npx wrangler d1 create ivcs-callback-leads
npx wrangler d1 execute ivcs-callback-leads --remote --file=./migrations/0001_callback_submissions.sql
```

In **Cloudflare Dashboard** → **Workers & Pages** → **illinois-valley-counseling** → **Settings** → **Functions** → **D1 bindings**: add binding name `CALLBACK_DB` to database `ivcs-callback-leads`.

Repeat the same binding for **Preview** if you use preview deployments.

### Deploy to production

The Pages project uses **direct upload** (not Git-connected). After merging to `gh-pages` and checking out that branch:

```bash
cd website && wrangler pages deploy . \
  --project-name=illinois-valley-counseling \
  --branch=gh-pages \
  --commit-hash="$(git rev-parse HEAD)"
```

Pages Functions live under `website/functions/`; run `wrangler pages dev` from `website/` so local dev picks them up (`No Functions` if you pass `website` from the repo root).

### List stored submissions

```bash
chmod +x website/scripts/list-callback-submissions.sh
./website/scripts/list-callback-submissions.sh 50
```

Or ad hoc:

```bash
npx wrangler d1 execute ivcs-callback-leads --remote --command \
  "SELECT id, created_at, name, phone, page, email_status FROM callback_submissions ORDER BY id DESC LIMIT 20;"
```

### Local test (Pages Function + D1)

```bash
cd website
npx wrangler d1 migrations apply ivcs-callback-leads --local
npx wrangler pages dev . --local
```

Submit a test form in the browser, then:

```bash
npx wrangler d1 execute ivcs-callback-leads --local --command \
  "SELECT * FROM callback_submissions ORDER BY id DESC LIMIT 5;"
```

### Automated callback form tests (no Wrangler)

From `website/`:

```bash
npm install
npx playwright install chromium
npm run test:callback-form
```

This runs Playwright against a local static server with a mock `/api/callback` handler (no real email or D1).