// Smoke tests for templates/render.js — enforces the README doctrine:
// "New creator records must round-trip through the same renderer without 500s."
//
// We render the locked design reference (KhKumalo), the lighter sample, and a
// minimal-but-structured record (the shape a freshly submitted empty-ish form
// produces) through every creator-facing renderer and assert: returns a
// non-empty HTML string, never throws. We also pin the XSS-escaping contract,
// since esc()/tinyMarkdown are module-private and only observable through output.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  renderCardHTML,
  renderRateCardHTML,
  renderPDFHTML,
  renderFormHTML,
  renderNotYoursHTML,
  renderRecoverHTML,
  renderLandingHTML,
  renderCalculatorHTML,
  renderAboutHTML,
  renderNotFoundHTML,
  renderCreateErrorHTML,
  renderPrivacyHTML,
  renderTermsHTML,
} from '../templates/render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_DIR = path.join(__dirname, '..', 'data-seed');
const loadSeed = (f) => JSON.parse(readFileSync(path.join(SEED_DIR, f), 'utf8'));

const khanyi = loadSeed('KhKumalo.json');
const sample = loadSeed('sample.json');

// The shape extractCreatorData() emits for a near-empty form submission: every
// nested container exists but is empty. This is the realistic "minimal record".
const minimal = {
  id: 'min001',
  createdAt: new Date().toISOString(),
  name: '',
  nameDetails: { first: '', last: '', full: '' },
  role: '', subtitle: '', handle: '', niche: null, location: null,
  tagline: '', bio: '', bioParagraphs: [], bioPillars: [],
  contact: { email: null, note: '', phone: null, whatsapp: null },
  email: null,
  platformsOld: {
    instagram: { handle: '', followers: 0, engagement: 0 },
    tiktok: { handle: '', followers: 0, engagement: 0 },
    youtube: { handle: '', followers: 0, avgViews: 0 },
  },
  reach: [], platforms: [], brands: [], packages: [], customRates: [], workPreview: [],
  audience: { gender: { male: '', female: '' }, age: [], locations: [] },
  rates: { hourly: 0, packages: { '3h': 0, '4h': 0, '8h': 0 } },
  photo: null,
  ownership: { owner_token: 'x'.repeat(32) },
};

const records = [
  ['KhKumalo (design reference)', khanyi],
  ['sample', sample],
  ['minimal', minimal],
];

const assertHtml = (html, label) => {
  assert.equal(typeof html, 'string', `${label}: returns a string`);
  assert.ok(html.length > 0, `${label}: non-empty`);
};

for (const [label, creator] of records) {
  test(`renderCardHTML does not throw for ${label}`, () => {
    assertHtml(renderCardHTML(creator, {}), label);
    // owner view exercises the owner-banner branch too
    assertHtml(renderCardHTML(creator, { isOwner: true, justCreated: true }), `${label} (owner)`);
  });

  test(`renderRateCardHTML does not throw for ${label}`, () => {
    assertHtml(renderRateCardHTML(creator, {}), label);
  });

  test(`renderPDFHTML does not throw for ${label}`, () => {
    assertHtml(renderPDFHTML(creator, null), label);
  });

  test(`renderFormHTML (edit/prefill) does not throw for ${label}`, () => {
    assertHtml(renderFormHTML(creator, { mode: 'kit' }), label);
    assertHtml(renderFormHTML(creator, { mode: 'rate-card' }), `${label} (rate-card)`);
  });

  test(`renderNotYoursHTML / renderRecoverHTML do not throw for ${label}`, () => {
    assertHtml(renderNotYoursHTML(creator), label);
    assertHtml(renderRecoverHTML(creator, {}), label);
    assertHtml(renderRecoverHTML(creator, { flash: 'mismatch' }), `${label} (flash)`);
  });
}

test('renderFormHTML(null) renders the blank create form', () => {
  assertHtml(renderFormHTML(null, { mode: 'kit' }), 'new kit');
  assertHtml(renderFormHTML(null, { mode: 'rate-card' }), 'new rate-card');
});

test('static pages render without a creator', () => {
  assertHtml(renderLandingHTML(), 'landing');
  assertHtml(renderCalculatorHTML(), 'calculator');
  assertHtml(renderAboutHTML(), 'about');
  assertHtml(renderNotFoundHTML({ what: 'creator' }), '404');
  assertHtml(renderCreateErrorHTML({ status: 500, message: 'boom' }), 'create-error');
  assertHtml(renderPrivacyHTML('# Privacy\n\nHello'), 'privacy');
  assertHtml(renderTermsHTML('# Terms\n\nHello'), 'terms');
});

test('creator-supplied values are HTML-escaped (no raw script tags in output)', () => {
  const xss = {
    ...minimal,
    name: '<script>alert(1)</script>',
    tagline: '"><img src=x onerror=alert(1)>',
  };
  const html = renderCardHTML(xss, {});
  assert.ok(!html.includes('<script>alert(1)</script>'), 'raw <script> must not survive');
  assert.ok(html.includes('&lt;script&gt;'), 'name is entity-escaped');
});

test('JSON-LD: a name containing </script> cannot break out of the ld+json tag', () => {
  // Regression: JSON.stringify does not escape < or >, so an unescaped name
  // could close the <script type="application/ld+json"> tag and inject markup.
  const evil = { ...minimal, name: '</script><img src=x onerror=alert(1)>' };
  const html = renderCardHTML(evil, {});
  assert.ok(!html.includes('</script><img'), 'JSON-LD must not be breakable via creator name');
  assert.ok(html.includes('\\u003c/script'), 'angle brackets are unicode-escaped inside JSON-LD');
});

test('tinyMarkdown link guard: javascript: URLs are not rendered as hrefs', () => {
  const html = renderPrivacyHTML('[click](javascript:alert(1))');
  assert.ok(!/href="javascript:/i.test(html), 'javascript: scheme must be rejected');
  // safe schemes still produce anchors
  const safe = renderPrivacyHTML('[home](/about)');
  assert.ok(/<a href="\/about">home<\/a>/.test(safe), 'relative links are allowed');
});
