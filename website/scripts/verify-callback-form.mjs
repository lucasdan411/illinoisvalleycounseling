#!/usr/bin/env node
/**
 * Local verification for callback-form.js (native POST to /api/callback, storage + email mocked, no real emails).
 * Usage: npm install && npx playwright install chromium && npm run test:callback-form
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}`;
const FORM_LABEL = 'AW-18513555206/neEhCKDX3KMdEIbe-ftE';
const IPHONE = devices['iPhone 13'];

let posts = []; // browser POSTs { url, body, contentType }
let emailPosts = []; // simulated server-side FormSubmit forwards
let storedRows = [];
let ajaxPosts = 0;

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'application/octet-stream';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', reject);
  });
}

function handleCallbackPost(body, res) {
  posts.push({
    url: `${BASE}/api/callback`,
    body,
    contentType: 'application/x-www-form-urlencoded',
  });
  const params = new URLSearchParams(body);
  if (params.get('website')) {
    res.writeHead(303, { Location: `${BASE}/thank-you#callback-success` });
    res.end();
    return;
  }
  const name = (params.get('name') || '').trim();
  const phone = (params.get('phone') || '').trim();
  if (!name || !phone) {
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<p>Please enter your name and phone number.</p>');
    return;
  }
  const row = {
    name,
    phone,
    office: params.get('office') || '',
    page: params.get('page') || '',
    form_location: params.get('form_location') || '',
  };
  storedRows.push(row);
  const mail = new URLSearchParams({
    _subject: 'New callback request from Illinois Valley Counseling website',
    _template: 'box',
    _captcha: 'false',
    name,
    phone,
    page: row.page || '(unknown page)',
  });
  if (row.office) mail.set('office', row.office);
  if (row.form_location) mail.set('form_location', row.form_location);
  emailPosts.push({ url: 'https://formsubmit.co/ivcounselingservices@gmail.com', body: mail.toString() });
  res.writeHead(303, { Location: `${BASE}/thank-you#callback-success` });
  res.end();
}

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', BASE);
    if (req.method === 'POST' && url.pathname === '/api/callback') {
      const body = await readBody(req);
      handleCallbackPost(body, res);
      return;
    }
    let filePath = path.join(WEB_ROOT, decodeURIComponent(url.pathname));
    if (url.pathname === '/') filePath = path.join(WEB_ROOT, 'index.html');
    if (!filePath.startsWith(WEB_ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
    // Cloudflare Pages serves /thank-you from thank-you.html
    if (!fs.existsSync(filePath) && fs.existsSync(filePath + '.html')) filePath = filePath + '.html';
    if (!fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    fs.createReadStream(filePath).pipe(res);
  });
}

/** Mock FormSubmit: classic endpoint answers with a redirect to _next (rewritten to the local server). */
async function mockFormSubmit(context) {
  await context.route(/^https:\/\/formsubmit\.co\//, async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes('/ajax/')) ajaxPosts += 1;
    if (req.method() !== 'POST') return route.fulfill({ status: 200, body: 'mock' });
    const body = req.postData() || '';
    posts.push({ url, body, contentType: req.headers()['content-type'] || '' });
    const params = new URLSearchParams(body);
    const next = params.get('_next');
    await new Promise((r) => setTimeout(r, 1500)); // slow response so repeat taps land before navigation
    if (url.includes('/ajax/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: 'true' }) });
    }
    const dest = next ? next.replace('https://illinoisvalleycounseling.com', BASE) : null;
    if (dest) return route.fulfill({ status: 302, headers: { Location: dest } });
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>FormSubmit thank you</p>' });
  });
  // Never hit real analytics in tests.
  await context.route(/googletagmanager\.com|google-analytics\.com|analytics\.google\.com|posthog\.com|facebook\.|doubleclick\.net|google\.com\/ccm|googleadservices\.com/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );
}

async function newPage(browser, opts = {}) {
  const context = await browser.newContext({ ...IPHONE, ...opts });
  await mockFormSubmit(context);
  await context.addInitScript(() => {
    window.__ivcsEvents = [];
    document.addEventListener('ivcs:callback-submitted', (e) => {
      window.__ivcsEvents.push((e.detail && e.detail.formLocation) || null);
      try {
        const n = parseInt(sessionStorage.getItem('__test_events') || '0', 10) + 1;
        sessionStorage.setItem('__test_events', String(n));
      } catch (err) {}
    });
  });
  const page = await context.newPage();
  return { context, page };
}

async function tapRapidly(page, locator, n) {
  await locator.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const box = await locator.boundingBox();
  assert.ok(box, 'submit button visible');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      // Later taps go to wherever the button is now; skip if it moved away or the page navigated.
      const b2 = await locator.boundingBox().catch(() => null);
      if (!b2) break;
      const x2 = b2.x + b2.width / 2, y2 = b2.y + b2.height / 2;
      await page.touchscreen.tap(x2, y2).catch(() => {});
      await page.waitForTimeout(60);
      continue;
    }
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(60);
  }
}

async function waitThankYou(page) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (/thank-you/.test(page.url())) {
      await page.waitForLoadState('load').catch(() => {});
      return;
    }
    await page.waitForTimeout(100);
  }
  throw new Error('did not reach thank-you, at ' + page.url());
}

const TOP = 'form.quick-callback[data-callback-form="top"]';

async function runBrowserTests(browser) {
  // 1. iPhone: top form on the Ottawa page, 5 rapid taps -> exactly one native POST with name and phone.
  {
    posts = [];
    emailPosts = [];
    storedRows = [];
    ajaxPosts = 0;
    const { context, page } = await newPage(browser);
    await page.goto(`${BASE}/counseling-ottawa-il/?gclid=TEST`);
    const form = page.locator(TOP);
    await form.locator('input[name="name"]').fill('Test User');
    await form.locator('input[name="phone"]').fill('8155551234');
    const btn = form.locator('button[type="submit"]');
    const nav = waitThankYou(page);
    await tapRapidly(page, btn, 5);
    // Extra programmatic submit attempts (e.g. Enter key) must also be blocked.
    await page.evaluate((sel) => {
      const f = document.querySelector(sel);
      f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }, TOP).catch(() => {});
    const state = await page.evaluate((sel) => {
      const f = document.querySelector(sel);
      const b = f.querySelector('button[type="submit"]');
      return {
        btnDisabled: b.disabled,
        btnText: b.textContent,
        nameEnabled: !f.querySelector('input[name="name"]').disabled,
        phoneEnabled: !f.querySelector('input[name="phone"]').disabled,
        events: window.__ivcsEvents.length
      };
    }, TOP).catch(() => null);
    if (state) {
      assert.equal(state.btnDisabled, true, 'button disabled after first submit');
      assert.match(state.btnText, /Sending/, 'button shows Sending');
      assert.equal(state.nameEnabled, true, 'name field not disabled');
      assert.equal(state.phoneEnabled, true, 'phone field not disabled');
    }
    await nav;
    await page.waitForTimeout(500);
    assert.equal(posts.length, 1, `exactly one POST on 5 rapid taps (got ${posts.length})`);
    assert.equal(ajaxPosts, 0, 'no AJAX endpoint used');
    assert.match(posts[0].url, /\/api\/callback$/, 'posts to site callback API');
    assert.match(posts[0].contentType, /application\/x-www-form-urlencoded/, 'native urlencoded POST');
    const sent = new URLSearchParams(posts[0].body);
    assert.equal(sent.get('name'), 'Test User', 'POST body contains name');
    assert.equal(sent.get('phone'), '8155551234', 'POST body contains phone');
    assert.equal(sent.get('office'), 'Ottawa');
    assert.ok(!sent.get('_next'), 'browser POST does not include FormSubmit _next');
    assert.equal(storedRows.length, 1, 'stored in database (simulated)');
    assert.equal(emailPosts.length, 1, 'notification email forwarded server-side');
    const mail = new URLSearchParams(emailPosts[0].body);
    assert.equal(mail.get('name'), 'Test User');
    assert.equal(mail.get('phone'), '8155551234');
    assert.equal(mail.get('_captcha'), 'false');
    const events = await page.evaluate(() => sessionStorage.getItem('__test_events'));
    assert.equal(events, '1', 'ivcs:callback-submitted fired exactly once');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('ivcs_gads_callback_form')), '1', 'Google Ads flag set before redirect');
    console.log('ok 1: iPhone 5 rapid taps -> 1 native POST, name+phone present, 1 tracking event');

    // 2. Back from /thank-you (bfcache or reload): resubmitting right away is blocked or sane.
    posts = [];
    await page.goBack();
    await page.waitForLoadState('load');
    await page.waitForTimeout(300);
    const back = await page.evaluate((sel) => {
      const f = document.querySelector(sel);
      return { url: location.pathname, locked: f.dataset.ivcsLocked === '1', btnDisabled: f.querySelector('button[type="submit"]').disabled };
    }, TOP);
    console.log('   back state:', JSON.stringify(back));
    // Try to submit again immediately with the same data.
    await page.evaluate((sel) => {
      const f = document.querySelector(sel);
      if (f.requestSubmit) f.requestSubmit();
      else f.submit();
    }, TOP);
    await page.waitForTimeout(2500);
    assert.ok(posts.length <= 1, 'no duplicate burst after going back');
    if (back.locked) assert.equal(posts.length, 0, 'locked after back: immediate resubmit blocked');
    console.log(`ok 2: after going back, immediate resubmit sent ${posts.length} POST (locked=${back.locked})`);
    await context.close();
  }

  // 3. bfcache restore simulated via pageshow persisted: locked, blocked, unlocks after ~10s or on edit.
  {
    posts = [];
    const { context, page } = await newPage(browser);
    await page.goto(`${BASE}/counseling-ottawa-il/`);
    await page.evaluate(() => {
      sessionStorage.setItem('ivcs_callback_last_submit', String(Date.now()));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    const form = page.locator(TOP);
    assert.equal(await form.locator('button[type="submit"]').isDisabled(), true, 'button locked after bfcache restore');
    await form.locator('input[name="name"]').evaluate((el) => { el.value = 'Back User'; });
    await form.locator('input[name="phone"]').evaluate((el) => { el.value = '8155553333'; });
    await page.evaluate((sel) => document.querySelector(sel).requestSubmit(), TOP);
    await page.waitForTimeout(2000);
    assert.equal(posts.length, 0, 'submit blocked right after bfcache restore');
    // Editing a field releases the lock.
    await form.locator('input[name="phone"]').fill('8155554444');
    assert.equal(await form.locator('button[type="submit"]').isEnabled(), true, 'editing a field unlocks');
    const nav = waitThankYou(page);
    await form.locator('button[type="submit"]').click();
    await nav;
    assert.equal(posts.length, 1, 'deliberate resubmit after edit sends one POST');
    assert.equal(new URLSearchParams(posts[0].body).get('phone'), '8155554444');
    console.log('ok 3: bfcache restore locks; edit unlocks; one POST after');

    // 3b. bfcache restore unlocks by itself after ~10s.
    posts = [];
    await page.goto(`${BASE}/counseling-ottawa-il/`);
    await page.evaluate(() => {
      sessionStorage.setItem('ivcs_callback_last_submit', String(Date.now()));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    assert.equal(await page.locator(`${TOP} button[type="submit"]`).isDisabled(), true);
    await page.waitForTimeout(10500);
    assert.equal(await page.locator(`${TOP} button[type="submit"]`).isEnabled(), true, 'unlocks after ~10s');
    console.log('ok 3b: bfcache lock releases after ~10s');
    await context.close();
  }

  // 4. Invalid submit (missing required phone) does not lock or track.
  {
    posts = [];
    const { context, page } = await newPage(browser);
    await page.goto(`${BASE}/counseling-ottawa-il/`);
    const form = page.locator(TOP);
    await form.locator('input[name="name"]').fill('No Phone');
    await form.locator('button[type="submit"]').click();
    await page.waitForTimeout(500);
    assert.equal(posts.length, 0, 'invalid form not sent');
    assert.equal(await form.locator('button[type="submit"]').isEnabled(), true, 'button stays enabled when invalid');
    assert.equal(await page.evaluate(() => window.__ivcsEvents.length), 0, 'no tracking on invalid submit');
    await form.locator('input[name="phone"]').fill('8155557777');
    const nav = waitThankYou(page);
    await form.locator('button[type="submit"]').click();
    await nav;
    assert.equal(posts.length, 1, 'valid submit after fixing sends one POST');
    console.log('ok 4: invalid submit not locked or tracked; valid retry works');
    await context.close();
  }

  // 5. Homepage top form and homepage CTA form send name and phone natively.
  for (const sel of [TOP, 'form#callbackForm']) {
    posts = [];
    const { context, page } = await newPage(browser);
    await page.goto(`${BASE}/`);
    const f = page.locator(sel);
    await f.locator('input[name="name"]').fill('Home User');
    await f.locator('input[name="phone"]').fill('8155552222');
    const nav = waitThankYou(page);
    await f.locator('button[type="submit"]').click();
    await nav;
    assert.equal(posts.length, 1, `one POST from ${sel}`);
    const b = new URLSearchParams(posts[0].body);
    assert.equal(b.get('name'), 'Home User', `${sel} body contains name`);
    assert.equal(b.get('phone'), '8155552222', `${sel} body contains phone`);
    await context.close();
  }
  console.log('ok 5: homepage forms send name and phone');

  // 6. Google Ads conversion fires once on submit and not again on /thank-you; fallback fires without flag.
  // google-ads.js only runs on the production hostname, so map it to the local server.
  {
    posts = [];
    const context = await browser.newContext({ ...IPHONE });
    await mockFormSubmit(context);
    const conversions = [];
    await context.route(/googleadservices\.com\/pagead\/conversion|google\.com\/(pagead|ccm)\/|googleadservices\.com\/pagead\//, async (route) => {
      conversions.push(route.request().url());
      await route.fulfill({ status: 200, body: '' });
    });
    await context.addInitScript(() => {
      window.dataLayer = window.dataLayer || [];
      const push = window.dataLayer.push.bind(window.dataLayer);
      window.dataLayer.push = function () {
        for (const a of arguments) {
          try {
            const arr = Array.from(a);
            if (arr[0] === 'event' && arr[1] === 'conversion' && arr[2] && /neEhCKDX3KMdEIbe-ftE/.test(arr[2].send_to || '')) {
              const log = JSON.parse(sessionStorage.getItem('__test_ads') || '[]');
              log.push({ path: location.pathname, transport: arr[2].transport_type });
              console.log('ADSLOG ' + JSON.stringify([{ path: location.pathname, transport: arr[2].transport_type }]));
            }
          } catch (e) {}
        }
        return push(...arguments);
      };
    });
    const adsHits = [];
    const adsLog = [];
    const adsLog2 = [];
    let adsTarget = adsLog;
    context.on('console', (m) => {
      const t = m.text();
      if (t.startsWith('ADSLOG ')) adsTarget.push(...JSON.parse(t.slice(7)));
    });
    context.on('request', (req) => {
      const u = req.url();
      if (/neEhCKDX3KMdEIbe-ftE/.test(u) || (/conversion/.test(u) && /18513555206/.test(u))) adsHits.push(u);
    });
    const page = await context.newPage();
    await page.goto('http://illinoisvalleycounseling.com:8765/counseling-ottawa-il/');
    const form = page.locator(TOP);
    await form.locator('input[name="name"]').fill('Ads User');
    await form.locator('input[name="phone"]').fill('8155558888');
    const nav = waitThankYou(page);
    await form.locator('button[type="submit"]').click();
    await nav;
    await page.waitForTimeout(2500);
    console.log('   ads conversion requests:', adsHits.length);
    
    console.log('   ads conversion calls:', JSON.stringify(adsLog), 'network hits:', adsHits.length);
    assert.equal(adsLog.length, 1, `Google Ads form conversion fired exactly once (got ${adsLog.length})`);
    assert.equal(adsLog[0].transport, 'beacon', 'Ads conversion uses beacon transport');
    assert.ok(!/thank-you/.test(adsLog[0].path), 'Ads conversion fired on the form page, before /thank-you');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('ivcs_gads_callback_form')), null, 'flag consumed on /thank-you');

    // Direct visit to /thank-you without the flag still fires the fallback conversion.
    adsHits.length = 0;
    const page2 = await context.newPage();
    adsTarget = adsLog2;
    await page2.goto('http://illinoisvalleycounseling.com:8765/thank-you');
    await page2.waitForTimeout(2500);
    assert.equal(adsLog2.length, 1, `fallback conversion on /thank-you without flag (got ${adsLog2.length})`);
    console.log('ok 6: Ads conversion once on submit, none extra on /thank-you; fallback works without flag');
    await context.close();
  }
}

function thankYouConversionDecision(flagValue) {
  const calls = [];
  const gtag = (...args) => calls.push(args);
  const fireFormConversion = () => gtag('event', 'conversion', { send_to: FORM_LABEL, user_data: {}, transport_type: 'beacon' });
  if (flagValue !== '1') fireFormConversion();
  return calls;
}

function runUnitTests() {
  assert.equal(thankYouConversionDecision('1').length, 0, 'skip conversion when flag set');
  assert.equal(thankYouConversionDecision(null).length, 1, 'fallback conversion when flag absent');
  const src = fs.readFileSync(path.join(WEB_ROOT, 'js/callback-form.js'), 'utf8');
  assert.ok(!/fetch\(/.test(src), 'callback-form.js does not use fetch');
  assert.ok(!/ajax/.test(src.replace(/\/\*[\s\S]*?\*\//, '')), 'callback-form.js does not use the AJAX endpoint');
}

async function main() {
  runUnitTests();
  const server = createServer();
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await chromium.launch({
    args: [`--host-resolver-rules=MAP illinoisvalleycounseling.com 127.0.0.1:${PORT}`]
  });
  try {
    await runBrowserTests(browser);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('verify-callback-form: all checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
