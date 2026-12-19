-- Matchyo migration 0001: participant profiles and admin roles.
--
-- Creates:
--   profiles      one general profile per Matchyo account, linked to Supabase Auth.
--                 Event-specific data lives in later tables (hackathon_memberships,
--                 interviews, ...), never here.
--   admin_roles   explicit administrator grants. No client-facing write policy:
--                 admins are granted only by running SQL as the project owner.
--
-- A trigger keeps profiles in step with auth.users. It is SECURITY DEFINER so the
-- insert bypasses RLS, and a failure inside it must never block sign-up: the
-- function logs the failure as a server-side warning and still returns the new user.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'General participant profile, one per Matchyo account. Event-specific participation data is stored separately.';

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- One-time backfill: create profiles for accounts that already exist.
-- Adds rows only; never modifies or deletes existing users or data.
insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    insert into public.profiles (id) values (new.id)
    on conflict (id) do nothing;
  exception
    when others then
      -- Never block account creation because of the profile row, but make the
      -- failure visible in the Postgres log so a missing profile can be traced
      -- and repaired (re-running the backfill above recreates missing rows).
      raise warning 'handle_new_user: profile creation failed for user %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table if not exists public.admin_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now()
);

comment on table public.admin_roles is
  'Matchyo administrators. Granted only by the project owner via SQL; there is no client-side path to admin.';

-- Helper used by RLS policies. SECURITY DEFINER so policies on other tables can
-- read admin_roles regardless of that table's own policies.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_roles
    where user_id = auth.uid()
  );
$$;

grant execute on function public.is_admin() to authenticated, anon;
