// Tests for scripts/calculator.js — the headline rate creators quote to brands.
// Pure functions. We pin the multiplier branches, the floor/rounding rules, and
// the platform-selection logic so a future formula change is a deliberate edit
// to these expectations rather than a silent regression.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { calculateRate, calculateOverall } from '../scripts/calculator.js';

test('calculateRate: result shape and rounding invariants', () => {
  const r = calculateRate({ platform: 'instagram', contentType: 'post', followers: 50000, engagement: 3 });
  for (const key of ['suggested', 'low', 'high']) {
    assert.equal(typeof r[key], 'number', `${key} is a number`);
    assert.equal(r[key] % 50, 0, `${key} is rounded to nearest 50`);
  }
  assert.ok(r.low <= r.suggested && r.suggested <= r.high, 'low <= suggested <= high');
  assert.ok(Array.isArray(r.assumptions) && r.assumptions.length > 0);
  assert.equal(r.stub, false);
});

test('calculateRate: enforces a R100 floor', () => {
  const r = calculateRate({ platform: 'instagram', contentType: 'story', followers: 100, engagement: 1 });
  assert.ok(r.suggested >= 100);
  assert.ok(r.low >= 100);
});

test('calculateRate: higher engagement yields a higher rate', () => {
  const base = { platform: 'instagram', contentType: 'post', followers: 100000 };
  const low = calculateRate({ ...base, engagement: 1 });    // <2% → 0.8x
  const mid = calculateRate({ ...base, engagement: 3 });    // neutral
  const high = calculateRate({ ...base, engagement: 9 });   // >=8% → 1.5x
  assert.ok(low.suggested < mid.suggested, 'low-engagement discounted below neutral');
  assert.ok(mid.suggested < high.suggested, 'high-engagement priced above neutral');
});

test('calculateRate: content-type multipliers (story < post < video < dedicated)', () => {
  const base = { platform: 'instagram', followers: 100000, engagement: 3 };
  const story = calculateRate({ ...base, contentType: 'story' });
  const post = calculateRate({ ...base, contentType: 'post' });
  const video = calculateRate({ ...base, contentType: 'reel' });
  const dedicated = calculateRate({ ...base, contentType: 'dedicated' });
  assert.ok(story.suggested < post.suggested, 'story discounted vs post');
  assert.ok(post.suggested < video.suggested, 'video premium over post');
  assert.ok(video.suggested < dedicated.suggested, 'dedicated is the top tier');
});

test('calculateRate: niche fit multipliers (standard < high < premium)', () => {
  const base = { platform: 'instagram', contentType: 'post', followers: 100000, engagement: 3 };
  const standard = calculateRate({ ...base, nicheFit: 'standard' });
  const highFit = calculateRate({ ...base, nicheFit: 'high' });
  const premium = calculateRate({ ...base, nicheFit: 'premium' });
  assert.ok(standard.suggested < highFit.suggested);
  assert.ok(highFit.suggested < premium.suggested);
  assert.match(premium.rationale, /[Pp]remium/);
});

test('calculateRate: usage rights multipliers (organic < standard < exclusive)', () => {
  const base = { platform: 'instagram', contentType: 'post', followers: 100000, engagement: 3 };
  const organic = calculateRate({ ...base, usage: 'organic' });
  const standard = calculateRate({ ...base, usage: 'standard' });
  const exclusive = calculateRate({ ...base, usage: 'exclusive' });
  assert.ok(organic.suggested < standard.suggested);
  assert.ok(standard.suggested < exclusive.suggested);
});

test('calculateRate: YouTube prices off avgViews, not followers', () => {
  const lowViews = calculateRate({ platform: 'youtube', contentType: 'video', avgViews: 10000 });
  const highViews = calculateRate({ platform: 'youtube', contentType: 'video', avgViews: 100000 });
  assert.ok(highViews.suggested > lowViews.suggested);
});

test('calculateOverall: errors when no platform stats provided', () => {
  const r = calculateOverall({});
  assert.ok(r.error, 'returns an error message');
  assert.deepEqual(r.breakdown, []);
});

test('calculateOverall: builds a breakdown row per filled platform', () => {
  const r = calculateOverall({
    ig: { followers: 50000, engagement: 3 },
    tt: { followers: 80000, engagement: 5 },
    yt: { subscribers: 20000, avgViews: 40000 },
  });
  assert.equal(r.breakdown.length, 3);
  const platforms = r.breakdown.map(b => b.platform).sort();
  assert.deepEqual(platforms, ['Instagram', 'TikTok', 'YouTube']);
});

test('calculateOverall: headline baseline tracks the strongest channel', () => {
  const r = calculateOverall({
    ig: { followers: 10000, engagement: 2 },
    tt: { followers: 500000, engagement: 8 },
  });
  const strongest = r.breakdown.reduce((a, b) => (b.suggested > a.suggested ? b : a), r.breakdown[0]);
  assert.equal(r.baseline, strongest.suggested);
  assert.equal(r.leadPlatform, strongest.platform);
});
