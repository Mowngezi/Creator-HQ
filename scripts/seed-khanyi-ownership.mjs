#!/usr/bin/env node
// scripts/seed-khanyi-ownership.mjs
//
// One-off migration that gives Khanyi's seed kit (data/KhKumalo.json) an
// ownership block, so Mongezi can edit her kit via the recovery flow on any
// browser. Run interactively from the project root:
//
//   node scripts/seed-khanyi-ownership.mjs
//
// Where it writes:
// - Supabase, when SUPABASE_URL and SUPABASE_SECRET_KEY are set (and
//   CREATORHQ_DISABLE_SUPABASE isn't true). This is the live store on Vercel.
//   Run from your own machine with the live keys in .env:
//     node --env-file=.env scripts/seed-khanyi-ownership.mjs
//   The kit's row must exist first (npm run migrate:khanyi).
// - Otherwise data/KhKumalo.json on disk (local dev, or a host with a volume).
// data/*.json is gitignored: never commit the result, because the owner
// token in it unlocks editing for anyone who has it.
//
// Prompts for a recovery contact (email or SA phone) + a date of birth.
// Writes ownership { owner_token, salt, contact_hash, dob_hash, contact_type,
// created_at } onto the JSON. Prints the recovery details so the operator can
// keep them somewhere safe — they're the ONLY way back if cookies are cleared.
//
// Idempotent: refuses to overwrite an existing ownership block unless --force
// is passed.

import { readFileSync, writeFileSync, existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createInterface } from 'readline';
import { createClient } from '@supabase/supabase-js';
import { buildOwnershipBlock, normaliseDob, detectContactType, isOwnershipRevoked } from '../lib/ownership.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const CREATOR_ID = 'KhKumalo';
const SEED_PATH = path.join(PROJECT_ROOT, 'data', `${CREATOR_ID}.json`);
const BUNDLED_PATH = path.join(PROJECT_ROOT, 'data-seed', `${CREATOR_ID}.json`);

const USE_SUPABASE = !!(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY)
  && process.env.CREATORHQ_DISABLE_SUPABASE !== 'true';
const supabase = USE_SUPABASE
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
  : null;

async function loadRecord() {
  if (USE_SUPABASE) {
    const { data, error } = await supabase
      .from('creators').select('id, data').eq('id', CREATOR_ID).maybeSingle();
    if (error) throw new Error(`Supabase read failed: ${error.message}`);
    if (!data) {
      console.error(`No creators row for ${CREATOR_ID} in Supabase. Run: npm run migrate:khanyi`);
      process.exit(1);
    }
    return data.data || {};
  }
  const src = existsSync(SEED_PATH) ? SEED_PATH : BUNDLED_PATH;
  if (!existsSync(src)) {
    console.error(`No record at ${SEED_PATH} or ${BUNDLED_PATH}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(src, 'utf8'));
}

async function saveRecord(json) {
  if (USE_SUPABASE) {
    const { error } = await supabase
      .from('creators').update({ data: json }).eq('id', CREATOR_ID);
    if (error) throw new Error(`Supabase write failed: ${error.message}`);
    return `Supabase creators row ${CREATOR_ID}`;
  }
  writeFileSync(SEED_PATH, JSON.stringify(json, null, 2) + '\n', 'utf8');
  return 'data/KhKumalo.json';
}

const args = new Set(process.argv.slice(2));
const FORCE = args.has('--force');

function prompt(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer).trim());
    });
  });
}

async function main() {
  const json = await loadRecord();

  // A revoked block (its secrets were published) counts as no block: it can
  // no longer unlock editing, so replacing it needs no --force.
  if (json.ownership && !FORCE && !isOwnershipRevoked(json.ownership)) {
    console.log('Khanyi already has an ownership block. Pass --force to overwrite.');
    console.log('Existing ownership.created_at:', json.ownership.created_at);
    process.exit(0);
  }

  console.log('');
  console.log('=== Seed Khanyi ownership ===');
  console.log('Use details YOU control. These are how you recover edit access on a new device.');
  console.log('Raw values will NOT be stored. We only persist hashes.');
  console.log('');

  let contact = '';
  let contactType = null;
  while (!contactType) {
    contact = await prompt('Recovery contact (email or SA phone, e.g. 0821234567): ');
    contactType = detectContactType(contact);
    if (!contactType) {
      console.log('Not recognised. Try again. Email needs @ + dot. Phone is 0 followed by 9 digits.');
    }
  }

  let dob = '';
  let normalised = '';
  while (!normalised) {
    dob = await prompt('Date of birth (YYYY-MM-DD or DD/MM/YYYY): ');
    normalised = normaliseDob(dob);
    if (!normalised) {
      console.log('Could not parse that date. Try again.');
    }
  }

  const ownership = buildOwnershipBlock({ contact, dob: normalised });

  json.ownership = ownership;
  const where = await saveRecord(json);

  console.log('');
  console.log(`=== ownership block written to ${where} ===`);
  console.log('Contact type:    ', ownership.contact_type);
  console.log('Created at:      ', ownership.created_at);
  console.log('Owner token:     ', ownership.owner_token);
  console.log('Salt:            ', ownership.salt);
  console.log('');
  console.log('Save these RECOVERY DETAILS somewhere private:');
  console.log('  Contact:       ', contact);
  console.log('  DOB:           ', normalised);
  console.log('');
  console.log('To restore edit access on a new device, hit /c/KhKumalo/recover and');
  console.log('enter the contact + DOB above. The cookie will be set on that browser.');
}

main().catch((err) => {
  console.error('seed-khanyi-ownership failed:', err);
  process.exit(1);
});
