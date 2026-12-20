-- Creator HQ: Supabase schema.
-- Run once in the Supabase SQL editor for a new project. Safe to re-run.
-- Matches what server.js and scripts/migrate-khanyi.mjs read and write.

create table if not exists public.creators (
  id               text primary key,
  auth_uid         uuid,                       -- set when a creator claims the kit (future sign-in)
  data             jsonb not null,             -- the whole creator record
  created_at       timestamptz not null default now(),
  stats_updated_at timestamptz not null default now()
);

create index if not exists creators_auth_uid_idx on public.creators (auth_uid);

-- Only the server (secret key) reads and writes this table. With RLS on and
-- no policies, the public key can't read creator records, ownership included.
alter table public.creators enable row level security;

-- Public bucket for cover photos. Photos are public on the kit anyway.
insert into storage.buckets (id, name, public)
values ('creator-photos', 'creator-photos', true)
on conflict (id) do nothing;
