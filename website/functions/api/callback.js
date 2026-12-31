/**
 * POST /api/callback — validate, store in Supabase (service role), forward email via FormSubmit.
 */

const NOTIFY_EMAIL_DEFAULT = 'ivcounselingservices@gmail.com';
const SITE_ORIGIN_DEFAULT = 'https://illinoisvalleycounseling.com';
const THANK_YOU_PATH = '/thank-you';
const TABLE = 'ivcs_callback_submissions';
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const EMAIL_RETRIES = 2;

function trim(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function pick(form, key) {
  const v = form.get(key);
  return trim(typeof v === 'string' ? v : '');
}

function siteOrigin(env) {
  return (env.SITE_ORIGIN || SITE_ORIGIN_DEFAULT).replace(/\/$/, '');
}

function thankYouUrl(request) {
  const url = new URL(request.url);
  url.pathname = THANK_YOU_PATH;
  url.search = '';
  url.hash = 'callback-success';
  return url.toString();
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function errorPage(message, backUrl, status = 400) {
  const safeBack = escapeHtml(backUrl || '/');
  const safeMsg = escapeHtml(message);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Callback request — Illinois Valley Counseling</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 32rem; margin: 3rem auto; padding: 0 1.25rem; line-height: 1.5; color: #2c2c2c; }
    h1 { font-size: 1.25rem; color: #0f3d3a; }
    a { color: #1a5f5a; }
    p { margin: 1rem 0; }
  </style>
</head>
<body>
  <h1>We could not send your callback request</h1>
  <p>${safeMsg}</p>
  <p><a href="${safeBack}">Go back and try again</a> or call us at <a href="tel:8159931614">(815) 993-1614</a>.</p>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function sha256Hex(input) {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function clientIpHash(env, ip) {
  if (!ip) return null;
  const salt = env.IP_HASH_SALT || 'ivcs-callback-v1';
  return sha256Hex(`${salt}:${ip}`);
}

function supabaseConfigured(env) {
  return !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

function supabaseHeaders(env, extra = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function countRecentSubmissions(env, ipHash) {
  if (!ipHash || !supabaseConfigured(env)) return 0;
  const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();
  const base = env.SUPABASE_URL.replace(/\/$/, '');
  const url =
    `${base}/rest/v1/${TABLE}?select=id` +
    `&client_ip_hash=eq.${encodeURIComponent(ipHash)}` +
    `&created_at=gte.${encodeURIComponent(since)}`;
  const res = await fetch(url, {
    headers: supabaseHeaders(env, { Prefer: 'count=exact' }),
  });
  if (!res.ok) {
    console.error('rate limit count failed', res.status, await res.text().catch(() => ''));
    return 0;
  }
  const range = res.headers.get('content-range') || '';
  const m = /\/(\d+)$/.exec(range);
  return m ? parseInt(m[1], 10) : 0;
}

async function insertSubmission(env, row) {
  const base = env.SUPABASE_URL.replace(/\/$/, '');
  const res = await fetch(`${base}/rest/v1/${TABLE}`, {
    method: 'POST',
    headers: supabaseHeaders(env, { Prefer: 'return=representation' }),
    body: JSON.stringify(row),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    return { ok: false, error: `Supabase insert HTTP ${res.status}: ${detail.slice(0, 300)}` };
  }
  const data = await res.json();
  const id = Array.isArray(data) && data[0] ? data[0].id : null;
  return { ok: true, id };
}

async function updateSubmission(env, id, patch) {
  const base = env.SUPABASE_URL.replace(/\/$/, '');
  const res = await fetch(`${base}/rest/v1/${TABLE}?id=eq.${id}`, {
    method: 'PATCH',
    headers: supabaseHeaders(env, { Prefer: 'return=minimal' }),
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    console.error('supabase patch failed', id, res.status, await res.text().catch(() => ''));
  }
}

async function forwardToFormSubmit(env, fields) {
  const email = env.NOTIFY_EMAIL || NOTIFY_EMAIL_DEFAULT;
  const origin = siteOrigin(env);
  const params = new URLSearchParams({
    _subject: 'New callback request from Illinois Valley Counseling website',
    _template: 'box',
    _captcha: 'false',
    name: fields.name,
    phone: fields.phone,
    page: fields.page || '(unknown page)',
  });
  if (fields.office) params.set('office', fields.office);
  if (fields.interest) params.set('interest', fields.interest);
  if (fields.preferred_time) params.set('preferred_time', fields.preferred_time);
  if (fields.form_location) params.set('form_location', fields.form_location);

  const res = await fetch(`https://formsubmit.co/${email}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'text/html,application/xhtml+xml',
      Origin: origin,
      Referer: `${origin}/`,
    },
    body: params.toString(),
    redirect: 'manual',
  });

  if (res.status === 200 || res.status === 302) {
    return { ok: true };
  }
  const detail = await res.text().catch(() => '');
  return { ok: false, error: `FormSubmit HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}` };
}

async function sendNotificationEmail(env, fields) {
  let lastError = null;
  for (let attempt = 1; attempt <= EMAIL_RETRIES; attempt++) {
    try {
      const mail = await forwardToFormSubmit(env, fields);
      if (mail.ok) return { ok: true, attempts: attempt };
      lastError = mail.error || 'unknown';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (attempt < EMAIL_RETRIES) {
      await new Promise((r) => setTimeout(r, 750));
    }
  }
  return { ok: false, error: lastError, attempts: EMAIL_RETRIES };
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return errorPage('Something went wrong reading the form. Please try again.', request.headers.get('Referer') || '/');
  }

  const honey = pick(form, 'website');
  if (honey) {
    return Response.redirect(thankYouUrl(request), 303);
  }

  const name = pick(form, 'name');
  const phone = pick(form, 'phone');
  const office = pick(form, 'office');
  const interest = pick(form, 'interest');
  const preferred_time = pick(form, 'preferred_time');
  let page = pick(form, 'page');
  const form_location = pick(form, 'form_location');

  const referer = request.headers.get('Referer') || '';
  const backUrl = referer.startsWith('http') ? referer : '/';

  if (!page && referer) {
    try {
      page = new URL(referer).pathname;
    } catch {
      page = '';
    }
  }

  if (!name || !phone) {
    return errorPage('Please enter your name and phone number so we can call you back.', backUrl);
  }

  if (name.length > 200 || phone.length > 40) {
    return errorPage('Please shorten your name or phone number and try again.', backUrl);
  }

  const clientIp = request.headers.get('CF-Connecting-IP') || '';
  const ipHash = await clientIpHash(env, clientIp);

  if (supabaseConfigured(env) && ipHash) {
    const recent = await countRecentSubmissions(env, ipHash);
    if (recent >= RATE_LIMIT_MAX) {
      return errorPage(
        'You have sent several callback requests recently. Please call us at (815) 993-1614 if you need help right away.',
        backUrl,
        429
      );
    }
  }

  const fields = { name, phone, office, interest, preferred_time, page, form_location };

  let rowId = null;
  let storageError = null;
  if (supabaseConfigured(env)) {
    const saved = await insertSubmission(env, {
      name,
      phone,
      office: office || null,
      interest: interest || null,
      preferred_time: preferred_time || null,
      page: page || null,
      form_location: form_location || null,
      email_status: 'pending',
      email_attempts: 0,
      client_ip_hash: ipHash,
    });
    if (saved.ok) {
      rowId = saved.id;
    } else {
      storageError = saved.error;
      console.error('callback storage failed', storageError);
    }
  } else {
    console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured');
    storageError = 'supabase_not_configured';
  }

  const mail = await sendNotificationEmail(env, fields);

  if (rowId != null) {
    await updateSubmission(env, rowId, {
      email_status: mail.ok ? 'sent' : 'failed',
      email_error: mail.ok ? null : mail.error,
      email_attempts: mail.attempts,
    });
  }

  if (!mail.ok) {
    console.error('callback email failed after retries', {
      rowId,
      storageError,
      error: mail.error,
    });
  }

  if (mail.ok || rowId != null) {
    return Response.redirect(thankYouUrl(request), 303);
  }

  if (storageError && !supabaseConfigured(env)) {
    return errorPage('Our callback form is temporarily unavailable. Please call (815) 993-1614.', backUrl, 503);
  }

  return errorPage(
    'We could not save your request or send it to our office. Please call (815) 993-1614 so we can help you.',
    backUrl,
    503
  );
}