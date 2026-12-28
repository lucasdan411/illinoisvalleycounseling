#!/usr/bin/env node
/**
 * Local verification for callback-form.js (mock FormSubmit, no real emails).
 * Usage: npm install playwright && npx playwright install chromium && node website/scripts/verify-callback-form.mjs
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}`;
const GADS_FORM_FLAG = 'ivcs_gads_callback_form';
const FORM_LABEL = 'AW-18513555206/neEhCKDX3KMdEIbe-ftE';

let postCount = 0;
const postBodies = [];
// Response the mock FormSubmit returns: 'ok' | 'success-false' | 'boolean-ok'
let mockMode = 'ok';

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'application/octet-stream';
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', BASE);

    if (url.pathname === '/mock-formsubmit' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => {
        body += c;
      });
      req.on('end', () => {
        setTimeout(() => {
          postCount += 1;
          postBodies.push(body);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (mockMode === 'success-false') {
            res.end(JSON.stringify({ success: 'false', message: 'Make sure you open this page through a web server, FormSubmit will not work in pages browsed as HTML files.' }));
          } else if (mockMode === 'boolean-ok') {
            res.end(JSON.stringify({ success: true, message: 'ok' }));
          } else {
            res.end(JSON.stringify({ success: 'true', message: 'The form was submitted successfully.' }));
          }
        }, 400);
      });
      return;
    }

    let filePath = path.join(WEB_ROOT, decodeURIComponent(url.pathname));
    if (url.pathname === '/') filePath = path.join(WEB_ROOT, 'index.html');
    if (!filePath.startsWith(WEB_ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    if (!fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType(filePath) });
    fs.createReadStream(filePath).pipe(res);
  });
}

/** Mirrors thank-you fallback in google-ads.js */
function thankYouConversionDecision(flagValue) {
  const calls = [];
  const gtag = (...args) => calls.push(args);
  const fireFormConversion = () => gtag('event', 'conversion', { send_to: FORM_LABEL, user_data: {}, transport_type: 'beacon' });
  const alreadySent = flagValue === '1';
  if (alreadySent) {
    // sessionStorage.removeItem in real code
  } else {
    fireFormConversion();
  }
  return calls;
}

async function runBrowserTests() {
  const server = createServer();
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

  const browser = await chromium.launch();
  const context = await browser.newContext();
  await context.addInitScript(() => {
    window.__ivcsCallbackEvents = 0;
    window.__gtagCalls = [];
    window.gtag = function () {
      window.__gtagCalls.push(Array.from(arguments));
    };
    window.posthog = {
      capture(name) {
        window.__phCalls = window.__phCalls || [];
        window.__phCalls.push(name);
      }
    };
    const origFetch = window.fetch;
    window.fetch = function (url, opts) {
      if (typeof url === 'string' && url.indexOf('formsubmit.co/ajax') !== -1) {
        return origFetch('/mock-formsubmit', opts);
      }
      return origFetch(url, opts);
    };
    document.addEventListener('ivcs:callback-submitted', () => {
      try {
        sessionStorage.setItem('__test_ivcs_event', '1');
      } catch (e) {}
    });
  });

  const page = await context.newPage();
  postCount = 0;
  await page.goto(`${BASE}/counseling-ottawa-il/`);

  const form = page.locator('form.quick-callback[data-callback-form="top"]');
  await form.locator('input[name="name"]').fill('Test User');
  await form.locator('input[name="phone"]').fill('8155551234');
  const submitBtn = form.locator('button[type="submit"]');

  const navigated = page.waitForURL(/thank-you/);
  await submitBtn.click();
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('form.quick-callback[data-callback-form="top"] button[type="submit"]');
      return btn && btn.disabled && /Sending/i.test(btn.textContent || '');
    },
    { timeout: 5000 }
  );
  await submitBtn.click({ force: true, timeout: 500 });
  await submitBtn.click({ force: true, timeout: 500 });

  await navigated;
  assert.equal(postCount, 1, 'exactly one POST to mock FormSubmit');

  // The POST body must carry the visitor's details (fields must be read before the form is disabled).
  const sent = JSON.parse(postBodies[0] || '{}');
  assert.equal(sent.name, 'Test User', 'POST body contains name');
  assert.equal(sent.phone, '8155551234', 'POST body contains phone');
  assert.ok('preferred_time' in sent, 'POST body contains preferred_time');
  assert.equal(sent.office, 'Ottawa', 'POST body contains hidden office field');
  assert.equal(sent._subject, 'New callback request from Illinois Valley Counseling website');
  assert.equal(sent._next, undefined, '_next stripped from AJAX payload');

  const events = await page.evaluate(() => sessionStorage.getItem('__test_ivcs_event'));
  assert.equal(events, '1', 'one ivcs:callback-submitted event');

  const flag = await page.evaluate(() => sessionStorage.getItem('ivcs_gads_callback_form'));
  assert.equal(flag, '1');

  postCount = 0;
  const page2 = await context.newPage();
  await page2.addInitScript(() => {
    window.fetch = () =>
      Promise.resolve({ ok: false, status: 500, statusText: 'err', json: () => Promise.resolve({}) });
  });
  await page2.goto(`${BASE}/counseling-ottawa-il/`);
  const form2 = page2.locator('form.quick-callback[data-callback-form="top"]');
  await form2.locator('input[name="name"]').fill('Err User');
  await form2.locator('input[name="phone"]').fill('8155559999');
  await form2.locator('button[type="submit"]').click();
  await page2.waitForSelector('.ivcs-callback-error');
  const errText = await page2.locator('.ivcs-callback-error').textContent();
  assert.match(errText, /993-1614/);
  assert.equal(await form2.locator('button[type="submit"]').isEnabled(), true);
  assert.equal(postCount, 0);

  // HTTP 200 with "success": "false" must be treated as a failure: error shown, form unlocked,
  // no redirect, no tracking event, no Google Ads flag.
  postCount = 0;
  postBodies.length = 0;
  mockMode = 'success-false';
  const page3 = await context.newPage();
  await page3.goto(`${BASE}/counseling-ottawa-il/`);
  const form3 = page3.locator('form.quick-callback[data-callback-form="top"]');
  await form3.locator('input[name="name"]').fill('False User');
  await form3.locator('input[name="phone"]').fill('8155550000');
  await form3.locator('button[type="submit"]').click();
  await page3.waitForSelector('.ivcs-callback-error');
  await page3.waitForTimeout(500);
  assert.equal(postCount, 1, 'one POST attempted in success:false case');
  const sent3 = JSON.parse(postBodies[0] || '{}');
  assert.equal(sent3.name, 'False User');
  assert.equal(sent3.phone, '8155550000');
  assert.match(page3.url(), /counseling-ottawa-il/, 'no redirect on success:false');
  assert.match(await page3.locator('.ivcs-callback-error').textContent(), /993-1614/);
  assert.equal(await form3.locator('button[type="submit"]').isEnabled(), true, 'button re-enabled on success:false');
  assert.equal(await form3.locator('input[name="name"]').isEnabled(), true, 'fields re-enabled on success:false');
  assert.equal(await page3.evaluate(() => sessionStorage.getItem('__test_ivcs_event')), null, 'no ivcs:callback-submitted on success:false');
  assert.equal(await page3.evaluate(() => sessionStorage.getItem('ivcs_gads_callback_form')), null, 'no Google Ads flag on success:false');
  assert.equal(await page3.evaluate(() => sessionStorage.getItem('ivcs_callback_last_submit')), null, 'cooldown cleared on success:false');

  // After a success:false failure the visitor can retry, and a boolean success:true counts as success.
  mockMode = 'boolean-ok';
  postCount = 0;
  postBodies.length = 0;
  const nav3 = page3.waitForURL(/thank-you/);
  await form3.locator('button[type="submit"]').click();
  await nav3;
  assert.equal(postCount, 1, 'retry after success:false sends one POST');
  assert.equal(JSON.parse(postBodies[0]).name, 'False User', 'retry body contains name');

  // Bottom form on the homepage and the homepage CTA form also send name and phone.
  mockMode = 'ok';
  for (const sel of ['form.quick-callback[data-callback-form="top"]', 'form#callbackForm']) {
    postCount = 0;
    postBodies.length = 0;
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => {
      const origFetch = window.fetch;
      window.fetch = function (url, opts) {
        if (typeof url === 'string' && url.indexOf('formsubmit.co/ajax') !== -1) {
          return origFetch('/mock-formsubmit', opts);
        }
        return origFetch(url, opts);
      };
    });
    const pg = await ctx.newPage();
    await pg.goto(`${BASE}/`);
    const f = pg.locator(sel);
    await f.locator('input[name="name"]').fill('Home User');
    await f.locator('input[name="phone"]').fill('8155552222');
    const nav = pg.waitForURL(/thank-you/);
    await f.locator('button[type="submit"]').click();
    await nav;
    assert.equal(postCount, 1, `one POST from ${sel}`);
    const b = JSON.parse(postBodies[0] || '{}');
    assert.equal(b.name, 'Home User', `${sel} body contains name`);
    assert.equal(b.phone, '8155552222', `${sel} body contains phone`);
    await ctx.close();
  }

  await browser.close();
  server.close();
}

function runUnitTests() {
  assert.equal(thankYouConversionDecision('1').length, 0, 'skip conversion when flag set');
  assert.equal(thankYouConversionDecision(null).length, 1, 'fallback conversion when flag absent');
  const c = thankYouConversionDecision(null)[0];
  assert.equal(c[1], 'conversion');
  assert.equal(c[2].transport_type, 'beacon');
}

async function main() {
  runUnitTests();
  await runBrowserTests();
  console.log('verify-callback-form: all checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});