/**
 * POST /api/callback — validate, store in D1, forward notification email via FormSubmit (server-side).
 * No public read API; submissions are listed via wrangler d1 (see README).
 */

const NOTIFY_EMAIL_DEFAULT = 'ivcounselingservices@gmail.com';
const THANK_YOU_PATH = '/thank-you';

function trim(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function pick(form, key) {
  const v = form.get(key);
  return trim(typeof v === 'string' ? v : '');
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

function errorPage(message, backUrl) {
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
    status: 400,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function forwardToFormSubmit(env, fields) {
  const email = env.NOTIFY_EMAIL || NOTIFY_EMAIL_DEFAULT;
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
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    redirect: 'manual',
  });

  if (res.status === 200 || res.status === 302) {
    return { ok: true };
  }
  const detail = await res.text().catch(() => '');
  return { ok: false, error: `FormSubmit HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}` };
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

  const fields = { name, phone, office, interest, preferred_time, page, form_location };

  if (!env.CALLBACK_DB) {
    console.error('CALLBACK_DB binding missing');
    return errorPage('Our callback form is temporarily unavailable. Please call (815) 993-1614.', backUrl);
  }

  const insert = await env.CALLBACK_DB.prepare(
    `INSERT INTO callback_submissions
      (name, phone, office, interest, preferred_time, page, form_location, email_status, client_ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  )
    .bind(name, phone, office || null, interest || null, preferred_time || null, page || null, form_location || null, clientIp || null)
    .run();

  const rowId = insert.meta?.last_row_id;

  let emailStatus = 'failed';
  let emailError = null;
  try {
    const mail = await forwardToFormSubmit(env, fields);
    if (mail.ok) {
      emailStatus = 'sent';
    } else {
      emailError = mail.error || 'unknown';
    }
  } catch (err) {
    emailError = err instanceof Error ? err.message : String(err);
  }

  if (rowId != null) {
    await env.CALLBACK_DB.prepare(
      `UPDATE callback_submissions SET email_status = ?, email_error = ? WHERE id = ?`
    )
      .bind(emailStatus, emailError, rowId)
      .run();
  }

  if (emailStatus !== 'sent') {
    console.error('callback email failed', { rowId, emailError });
  }

  return Response.redirect(thankYouUrl(request), 303);
}