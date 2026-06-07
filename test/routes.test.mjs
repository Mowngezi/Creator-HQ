// HTTP integration tests for the Express app (server.js) via supertest.
//
// Runs the app in disk-only mode (no Supabase, no network) with auth disabled —
// the pilot's default deploy posture. Covers route wiring that unit tests can't
// see: status codes, owner-gating, bot guards, validation, rate limiting, and
// the auth feature flag. Records created during tests live in data/<id>.json
// (gitignored) and are cleaned up in the after() hook.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { existsSync, unlinkSync } from 'node:fs';

// Must be set before importing server.js so module-load reads them.
process.env.NODE_ENV = 'test';
process.env.CREATORHQ_DISABLE_SUPABASE = 'true';
delete process.env.CREATORHQ_AUTH_ENABLED;

const { default: app } = await import('../server.js');
const { default: request } = await import('supertest');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');

// Track ids we create so we can delete their JSON after the run.
const createdIds = [];
after(() => {
  for (const id of createdIds) {
    const f = path.join(DATA_DIR, `${id}.json`);
    if (existsSync(f)) { try { unlinkSync(f); } catch { /* ignore */ } }
  }
});

// Valid create payload: passes honeypot (empty), min-fill-time (>3s), recovery
// contact + DOB validation.
function validCreateBody(overrides = {}) {
  return {
    form_rendered_at: String(Date.now() - 5000),
    hp_check: '',
    recovery_contact: 'creator@example.com',
    recovery_dob: '1995-06-15',
    name: 'Test Creator',
    ...overrides,
  };
}

async function createKit(agent, overrides = {}) {
  const res = await agent.post('/create').type('form').send(validCreateBody(overrides));
  assert.equal(res.status, 302, 'create redirects on success');
  const id = res.headers.location.match(/\/c\/([^/?]+)/)[1];
  createdIds.push(id);
  return id;
}

test('GET /healthz returns plaintext ok', async () => {
  const res = await request(app).get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(res.text, 'ok');
});

test('GET /health returns JSON ok', async () => {
  const res = await request(app).get('/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
});

test('GET / serves the landing page', async () => {
  const res = await request(app).get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /html/);
});

test('GET /c/:id for an unknown id renders branded 404', async () => {
  const res = await request(app).get('/c/does-not-exist');
  assert.equal(res.status, 404);
  assert.match(res.headers['content-type'], /html/);
});

test('unknown route falls through to the 404 catch-all', async () => {
  const res = await request(app).get('/no/such/page');
  assert.equal(res.status, 404);
  assert.match(res.headers['content-type'], /html/);
});

test('POST /api/calculate returns a rate result', async () => {
  const res = await request(app)
    .post('/api/calculate')
    .send({ platform: 'instagram', contentType: 'post', followers: 50000, engagement: 3 });
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.suggested, 'number');
});

test('POST /api/calculate/overall returns a baseline', async () => {
  const res = await request(app)
    .post('/api/calculate/overall')
    .send({ ig: { followers: 50000, engagement: 3 } });
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.baseline, 'number');
});

test('auth disabled: POST /api/auth/login returns 503', async () => {
  const res = await request(app).post('/api/auth/login').send({ identifier: 'a@b.com' });
  assert.equal(res.status, 503);
  assert.match(res.body.error, /disabled/i);
});

// ── /create validation + bot guards ──────────────────────────────────────────

test('POST /create rejects a missing recovery contact with 400', async () => {
  const res = await request(app).post('/create').type('form')
    .send(validCreateBody({ recovery_contact: '' }));
  assert.equal(res.status, 400);
});

test('POST /create rejects an out-of-range DOB year with 400', async () => {
  const res = await request(app).post('/create').type('form')
    .send(validCreateBody({ recovery_dob: '1850-01-01' }));
  assert.equal(res.status, 400);
});

test('POST /create honeypot trip redirects to /new without saving', async () => {
  const res = await request(app).post('/create').type('form')
    .send(validCreateBody({ hp_check: 'i-am-a-bot' }));
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/new');
});

test('POST /create min-fill-time trip (submitted instantly) redirects to /new', async () => {
  const res = await request(app).post('/create').type('form')
    .send(validCreateBody({ form_rendered_at: String(Date.now()) }));
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/new');
});

// ── owner-gating ─────────────────────────────────────────────────────────────

test('create → owner can open the edit form; a stranger gets NotYours (403)', async () => {
  const agent = request.agent(app); // persists the owner cookie set by /create
  const id = await createKit(agent);

  // Owner (same agent, carries chq_owner_<id> cookie) → 200 form.
  const ownerRes = await agent.get(`/c/${id}/edit`);
  assert.equal(ownerRes.status, 200);
  assert.match(ownerRes.headers['content-type'], /html/);

  // Stranger (fresh request, no cookie) → 403.
  const strangerRes = await request(app).get(`/c/${id}/edit`);
  assert.equal(strangerRes.status, 403);

  // The public kit page is readable by anyone → 200.
  const publicRes = await request(app).get(`/c/${id}`);
  assert.equal(publicRes.status, 200);
});

test('POST /c/:id/update by a non-owner returns 403 JSON', async () => {
  const agent = request.agent(app);
  const id = await createKit(agent);
  const res = await request(app).post(`/c/${id}/update`).type('form').send({ name: 'Hacker' });
  assert.equal(res.status, 403);
  assert.match(res.body.error, /authoris/i);
});

// ── recovery rate limiting ───────────────────────────────────────────────────

test('recovery: 6th wrong attempt is rate-limited with 429', async () => {
  const agent = request.agent(app); // owner agent, but recovery is for non-owners
  const id = await createKit(agent);

  // Use a fresh, cookie-jarred agent that is NOT the owner so verifyOwnership
  // doesn't short-circuit, but the rate-limit cookie still accumulates.
  const stranger = request.agent(app);
  const wrong = { recovery_contact: 'wrong@example.com', recovery_dob: '2000-01-01' };

  for (let i = 0; i < 5; i++) {
    const r = await stranger.post(`/c/${id}/recover`).type('form').send(wrong);
    assert.equal(r.status, 401, `attempt ${i + 1} is an auth mismatch`);
  }
  const sixth = await stranger.post(`/c/${id}/recover`).type('form').send(wrong);
  assert.equal(sixth.status, 429, '6th attempt is rate-limited');
});

test('recovery: correct contact + DOB sets the owner cookie and redirects to the kit', async () => {
  const owner = request.agent(app);
  const id = await createKit(owner);

  const recoverer = request.agent(app);
  const res = await recoverer.post(`/c/${id}/recover`).type('form')
    .send({ recovery_contact: 'creator@example.com', recovery_dob: '1995-06-15' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, `/c/${id}`);

  // Cookie now present → this agent can open the edit form.
  const editRes = await recoverer.get(`/c/${id}/edit`);
  assert.equal(editRes.status, 200);
});
