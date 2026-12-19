-- Matchyo migration 0002: hackathon listings.
--
-- Admin-managed listings. Every optional display field is nullable so nothing has
-- to be fabricated: prizes, tracks, eligibility and dates are shown only when the
-- administrator has real information.
--
-- Dates are kept deliberately separate:
--   starts_at / ends_at            the event itself
--   registration_deadline          applications to join close (optional)
--   submission_deadline            entries close (optional)
-- All timestamps are timestamptz stored in UTC. `timezone` holds the organiser's
-- IANA zone (e.g. 'Africa/Lagos') so the interface can show event-local times.

create table if not exists public.hackathons (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  name text not null check (char_length(name) between 1 and 120),
  description text not null check (char_length(description) <= 5000),
  organiser text not null check (char_length(organiser) between 1 and 120),
  starts_at timestamptz,
  ends_at timestamptz,
  registration_deadline timestamptz,
  submission_deadline timestamptz,
  prize_pool text check (char_length(prize_pool) <= 200),
  -- Array of { "place": string, "reward": string } objects; null = not announced.
  prizes jsonb check (prizes is null or jsonb_typeof(prizes) = 'array'),
  tracks text[] not null default '{}' check (char_length(array_to_string(tracks, ',')) <= 1000),
  required_technologies text[] not null default '{}'
    check (char_length(array_to_string(required_technologies, ',')) <= 1000),
  eligibility text check (char_length(eligibility) <= 2000),
  official_url text not null check (official_url ~ '^https://'),
  timezone text check (timezone is null or timezone ~ '^[A-Za-z]+(/[A-Za-z0-9_+-]+)*$'),
  status text not null default 'draft' check (status in ('draft', 'published')),
  membership_closed boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Event dates must be ordered, and deadlines must not fall after the event.
  constraint hackathons_dates_ordered
    check (starts_at is null or ends_at is null or ends_at > starts_at),
  constraint hackathons_registration_before_end
    check (registration_deadline is null or ends_at is null or registration_deadline <= ends_at),
  constraint hackathons_submission_before_end
    check (submission_deadline is null or ends_at is null or submission_deadline <= ends_at)
);

comment on table public.hackathons is
  'Hackathon listings, curated by Matchyo administrators. Published listings are public; drafts are admin-only.';

create trigger hackathons_set_updated_at
  before update on public.hackathons
  for each row execute function public.set_updated_at();

create index hackathons_status_idx on public.hackathons (status);
create index hackathons_starts_at_idx on public.hackathons (starts_at);

-- A hackathon is joinable when it is published, membership has not been closed by
-- an admin, the registration deadline (if any) has not passed, and the event has
-- not ended. Enforced again here for RLS; the UI shows the same rule.
create or replace function public.is_hackathon_joinable(hackathon_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.hackathons h
    where h.id = is_hackathon_joinable.hackathon_id
      and h.status = 'published'
      and not h.membership_closed
      and (h.registration_deadline is null or h.registration_deadline > now())
      and (h.ends_at is null or h.ends_at > now())
  );
$$;

grant execute on function public.is_hackathon_joinable(uuid) to authenticated, anon;
