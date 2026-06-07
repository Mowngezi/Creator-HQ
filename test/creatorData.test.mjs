// Tests for lib/creatorData.mjs — the untrusted form-body parser.
// Focus: the scalar-vs-array coercion, empty-row filtering, the wa_same /
// name / bio fallbacks, and indexed brand-evidence parsing.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { extractCreatorData } from '../lib/creatorData.mjs';

test('empty body yields a fully-structured record with empty containers', () => {
  const d = extractCreatorData({});
  assert.equal(d.name, '');
  assert.deepEqual(d.nameDetails, { first: '', last: '', full: '' });
  assert.equal(d.niche, null);
  assert.equal(d.location, null);
  assert.deepEqual(d.reach, []);
  assert.deepEqual(d.platforms, []);
  assert.deepEqual(d.brands, []);
  assert.deepEqual(d.packages, []);
  assert.deepEqual(d.customRates, []);
  assert.deepEqual(d.workPreview, []);
  assert.deepEqual(d.audience, { gender: { male: '', female: '' }, age: [], locations: [] });
  assert.deepEqual(d.rates, { hourly: 0, packages: { '3h': 0, '4h': 0, '8h': 0 } });
  assert.deepEqual(d.contact, { email: null, note: '', phone: null, whatsapp: null });
});

test('name: structured first/last falls back into the top-level string', () => {
  const d = extractCreatorData({ name_first: 'Khanyi', name_last: 'Kumalo' });
  assert.equal(d.name, 'Khanyi Kumalo');
  assert.equal(d.nameDetails.full, 'Khanyi Kumalo');
});

test('name: explicit top-level name wins over split fields', () => {
  const d = extractCreatorData({ name: 'Full Name', name_first: 'Ignored' });
  assert.equal(d.name, 'Full Name');
});

test('bio: falls back to joined paragraphs when no textarea bio given', () => {
  const d = extractCreatorData({ bio_paragraph: ['One.', '  ', 'Two.'] });
  assert.deepEqual(d.bioParagraphs, ['One.', 'Two.']); // blank dropped
  assert.equal(d.bio, 'One.\n\nTwo.');
});

test('wa_same=on copies phone into whatsapp', () => {
  const d = extractCreatorData({ phone: '0821234567', wa_same: 'on', whatsapp: '0119999999' });
  assert.equal(d.contact.whatsapp, '0821234567');
});

test('whatsapp falls back to phone when not provided and wa_same off', () => {
  const d = extractCreatorData({ phone: '0821234567' });
  assert.equal(d.contact.whatsapp, '0821234567');
  const d2 = extractCreatorData({ phone: '0821234567', whatsapp: '0119999999' });
  assert.equal(d2.contact.whatsapp, '0119999999');
});

test('numeric fields coerce, blanks become 0', () => {
  const d = extractCreatorData({ ig_followers: '50000', ig_engagement: '4.2', rate_hourly: 'abc' });
  assert.equal(d.platformsOld.instagram.followers, 50000);
  assert.equal(d.platformsOld.instagram.engagement, 4.2);
  assert.equal(d.rates.hourly, 0); // non-numeric → 0
});

test('repeated fields: a single scalar is treated as a one-row array', () => {
  // Express delivers one repeated field as a scalar; [].concat must normalise it.
  const d = extractCreatorData({ reach_label: 'Total Reach', reach_value: '1.2M' });
  assert.deepEqual(d.reach, [{ label: 'Total Reach', value: '1.2M' }]);
});

test('repeated fields: arrays map row-wise and drop empty rows', () => {
  const d = extractCreatorData({
    rate_label: ['Post', '', 'Story'],
    rate_amount: ['1500', '0', '500'],
    rate_note: ['per post', '', ''],
  });
  // The middle row has no label and amount 0 → filtered out.
  assert.equal(d.customRates.length, 2);
  assert.deepEqual(d.customRates[0], { label: 'Post', amount: 1500, note: 'per post' });
  assert.deepEqual(d.customRates[1], { label: 'Story', amount: 500, note: '' });
});

test('custom rates are driven by the label field: a lone scalar amount yields no rows', () => {
  // [].concat('' || []) === [] because an empty-string label is falsy, so the
  // map has nothing to iterate. An amount with no label row is therefore dropped.
  const d = extractCreatorData({ rate_label: '', rate_amount: '999', rate_note: '' });
  assert.deepEqual(d.customRates, []);
});

test('within a multi-row array, an amount-only row (blank label) is kept', () => {
  const d = extractCreatorData({
    rate_label: ['', 'Post'],
    rate_amount: ['999', '1500'],
    rate_note: ['', ''],
  });
  assert.equal(d.customRates.length, 2);
  assert.deepEqual(d.customRates[0], { label: '', amount: 999, note: '' });
  assert.deepEqual(d.customRates[1], { label: 'Post', amount: 1500, note: '' });
});

test('brands: indexed evidence URLs are parsed per brand, up to 3', () => {
  const d = extractCreatorData({
    brand_name: ['Nike', 'Adidas'],
    brand_category: ['Sport', 'Sport'],
    brand_0_evidence_0: 'https://insta.com/a',
    brand_0_evidence_1: 'https://insta.com/b',
    brand_0_evidence_2: '',
    brand_1_evidence_0: 'https://tiktok.com/c',
  });
  assert.equal(d.brands.length, 2);
  assert.deepEqual(d.brands[0].evidence, ['https://insta.com/a', 'https://insta.com/b']);
  assert.deepEqual(d.brands[1].evidence, ['https://tiktok.com/c']);
});

test('packages: highlight flag set by index membership', () => {
  const d = extractCreatorData({
    package_name: ['Basic', 'Pro'],
    package_price: ['R1000', 'R5000'],
    package_desc: ['', 'Everything'],
    package_highlight: '1', // index 1 (Pro) highlighted
  });
  assert.equal(d.packages.length, 2);
  assert.equal(d.packages[0].highlight, false);
  assert.equal(d.packages[1].highlight, true);
});

test('audience age + location rows pair label with percentage', () => {
  const d = extractCreatorData({
    audience_male: '40',
    audience_female: '60',
    audience_age_range: ['18-24', '25-34'],
    audience_age_pct: ['55', '45'],
    audience_location: ['Johannesburg', ''],
    audience_location_pct: ['70', '30'],
  });
  assert.equal(d.audience.gender.male, '40');
  assert.deepEqual(d.audience.age, [
    { range: '18-24', percentage: '55' },
    { range: '25-34', percentage: '45' },
  ]);
  // blank location dropped, even though a pct was supplied
  assert.deepEqual(d.audience.locations, [{ name: 'Johannesburg', percentage: '70' }]);
});
