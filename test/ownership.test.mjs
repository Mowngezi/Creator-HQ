// Tests for lib/ownership.mjs — the access-control model for the pilot.
// Pure functions, no network, no filesystem. The negative cases matter most:
// a regression that makes verifyOwnership return true for the wrong token, or
// normaliseDob silently change shape, locks creators out of their own kits.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  normaliseDob,
  detectContactType,
  buildOwnershipBlock,
  verifyRecoveryCredentials,
  verifyOwnership,
} from '../lib/ownership.mjs';

test('normaliseDob: accepts YYYY-MM-DD and zero-pads', () => {
  assert.equal(normaliseDob('1990-01-05'), '1990-01-05');
  assert.equal(normaliseDob('1990-1-5'), '1990-01-05');
});

test('normaliseDob: accepts DD/MM/YYYY and canonicalises to YYYY-MM-DD', () => {
  assert.equal(normaliseDob('05/01/1990'), '1990-01-05');
  assert.equal(normaliseDob('5/1/1990'), '1990-01-05');
});

test('normaliseDob: rejects garbage and empty input', () => {
  assert.equal(normaliseDob(''), '');
  assert.equal(normaliseDob(null), '');
  assert.equal(normaliseDob('not-a-date'), '');
  assert.equal(normaliseDob('1990/01/05'), ''); // wrong separator for YYYY form
  assert.equal(normaliseDob('1990-13'), '');     // incomplete
});

test('detectContactType: email', () => {
  assert.equal(detectContactType('you@example.com'), 'email');
  assert.equal(detectContactType('  YOU@Example.com  '), 'email');
});

test('detectContactType: SA phone, local and +27 forms', () => {
  assert.equal(detectContactType('0821234567'), 'phone');
  assert.equal(detectContactType('082 123 4567'), 'phone');
  assert.equal(detectContactType('+27821234567'), 'phone');
});

test('detectContactType: rejects malformed contacts', () => {
  assert.equal(detectContactType(''), null);
  assert.equal(detectContactType(null), null);
  assert.equal(detectContactType('082123456'), null);   // 9 digits, too short
  assert.equal(detectContactType('+2782123456'), null);  // +27 with wrong length
  assert.equal(detectContactType('justtext'), null);
});

test('buildOwnershipBlock: hashes credentials, never stores raw values', () => {
  const block = buildOwnershipBlock({ contact: 'you@example.com', dob: '1990-01-05' });
  assert.ok(block.owner_token && block.owner_token.length === 32);
  assert.ok(block.salt && block.salt.length === 16);
  assert.equal(block.contact_type, 'email');
  // Hashes present, raw values absent.
  assert.ok(block.contact_hash && block.contact_hash !== 'you@example.com');
  assert.ok(block.dob_hash && block.dob_hash !== '1990-01-05');
  assert.ok(typeof block.created_at === 'string');
});

test('verifyRecoveryCredentials: round-trips matching contact + DOB', () => {
  const ownership = buildOwnershipBlock({ contact: 'you@example.com', dob: '1990-01-05' });
  const creator = { id: 'abc', ownership };
  assert.equal(verifyRecoveryCredentials(creator, 'you@example.com', '1990-01-05'), true);
  // Same DOB in the alternate input format still matches (normalisation).
  assert.equal(verifyRecoveryCredentials(creator, 'you@example.com', '05/01/1990'), true);
  // Contact normalisation: case + whitespace insensitive.
  assert.equal(verifyRecoveryCredentials(creator, '  YOU@Example.com ', '1990-01-05'), true);
});

test('verifyRecoveryCredentials: rejects wrong DOB or wrong contact', () => {
  const ownership = buildOwnershipBlock({ contact: 'you@example.com', dob: '1990-01-05' });
  const creator = { id: 'abc', ownership };
  assert.equal(verifyRecoveryCredentials(creator, 'you@example.com', '1990-01-06'), false);
  assert.equal(verifyRecoveryCredentials(creator, 'wrong@example.com', '1990-01-05'), false);
});

test('verifyRecoveryCredentials: false when ownership block is missing or partial', () => {
  assert.equal(verifyRecoveryCredentials({ id: 'x' }, 'you@example.com', '1990-01-05'), false);
  assert.equal(verifyRecoveryCredentials({ id: 'x', ownership: {} }, 'you@example.com', '1990-01-05'), false);
  assert.equal(verifyRecoveryCredentials(null, 'you@example.com', '1990-01-05'), false);
});

test('verifyRecoveryCredentials: false on invalid (unhashable) inputs', () => {
  const ownership = buildOwnershipBlock({ contact: 'you@example.com', dob: '1990-01-05' });
  const creator = { id: 'abc', ownership };
  // hashCredentials throws on empty/invalid DOB; verify must swallow and return false.
  assert.equal(verifyRecoveryCredentials(creator, 'you@example.com', ''), false);
});

// verifyOwnership reads the owner cookie off an Express-like req. We fake the
// shape cookie-parser produces: req.cookies['chq_owner_<id>'].
function reqWithOwnerCookie(creatorId, token) {
  const cookies = {};
  if (token !== undefined) cookies[`chq_owner_${creatorId}`] = token;
  return { cookies };
}

test('verifyOwnership: true when cookie token matches stored owner_token', () => {
  const ownership = buildOwnershipBlock({ contact: 'you@example.com', dob: '1990-01-05' });
  const creator = { id: 'abc', ownership };
  const req = reqWithOwnerCookie('abc', ownership.owner_token);
  assert.equal(verifyOwnership(req, creator), true);
});

test('verifyOwnership: false on wrong token, missing cookie, or no ownership', () => {
  const ownership = buildOwnershipBlock({ contact: 'you@example.com', dob: '1990-01-05' });
  const creator = { id: 'abc', ownership };
  assert.equal(verifyOwnership(reqWithOwnerCookie('abc', 'deadbeef'), creator), false);
  assert.equal(verifyOwnership(reqWithOwnerCookie('abc', undefined), creator), false);
  assert.equal(verifyOwnership({ cookies: {} }, creator), false);
  assert.equal(verifyOwnership(reqWithOwnerCookie('abc', ownership.owner_token), { id: 'abc' }), false);
});
