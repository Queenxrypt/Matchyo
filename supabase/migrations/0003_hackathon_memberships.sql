-- Matchyo migration 0003: hackathon memberships.
--
-- One row per participant per hackathon. The unique constraint makes duplicate
-- membership impossible at the database level, and every event-specific record
-- added in later stages (interview, preferences, matches) will hang off this row,
-- keeping each hackathon's participation data isolated.

create table if not exists public.hackathon_memberships (
  id uuid primary key default gen_random_uuid(),
  hackathon_id uuid not null references public.hackathons (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  unique (hackathon_id, user_id)
);

comment on table public.hackathon_memberships is
  'Event-specific membership: one row per participant per hackathon. Participants manage only their own rows.';

create index hackathon_memberships_user_idx on public.hackathon_memberships (user_id);
create index hackathon_memberships_hackathon_idx on public.hackathon_memberships (hackathon_id);
