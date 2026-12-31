#!/usr/bin/env node
/**
 * One-off check: server-side FormSubmit POST with site Origin/Referer (same as Pages Function).
 * Usage: node scripts/test-formsubmit-forward.mjs
 * Does not store anything; sends a clearly labeled test row.
 */
const origin = process.env.SITE_ORIGIN || 'https://illinoisvalleycounseling.com';
const email = process.env.NOTIFY_EMAIL || 'ivcounselingservices@gmail.com';

const params = new URLSearchParams({
  _subject: 'IVCS callback API test (ignore)',
  _template: 'box',
  _captcha: 'false',
  name: 'FormSubmit forward test',
  phone: '8155550001',
  page: 'scripts/test-formsubmit-forward.mjs',
});

const res = await fetch(`https://formsubmit.co/${email}`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    Origin: origin.replace(/\/$/, ''),
    Referer: `${origin.replace(/\/$/, '')}/`,
  },
  body: params.toString(),
  redirect: 'manual',
});

console.log('status', res.status);
console.log('location', res.headers.get('location'));
const text = await res.text();
if (text) console.log('body', text.slice(0, 200));
process.exit(res.status === 200 || res.status === 302 ? 0 : 1);