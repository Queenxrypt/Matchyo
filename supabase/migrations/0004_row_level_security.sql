-- Matchyo migration 0004: Row Level Security.
--
-- Rules:
--   * Published hackathon listings are readable by anyone, signed in or not.
--     Drafts are readable, creatable and updatable by administrators only.
--     Hackathons are never deleted through the client; admins unpublish instead.
--   * A membership row belongs to exactly one participant: only its owner can
--     read or create it, and only for a hackathon that is joinable.
--     There are no update or delete policies.
--   * Profiles are readable and editable only by their owner; rows are created
--     by the sign-up trigger (0001), not by the client.
--   * admin_roles is readable (own row) but has no client write policy at all:
--     admin cannot be granted through the app or public sign-up.

alter table public.profiles enable row level security;
alter table public.admin_roles enable row level security;
alter table public.hackathons enable row level security;
alter table public.hackathon_memberships enable row level security;

-- profiles ------------------------------------------------------------------
create policy profiles_select_own on public.profiles
  for select using (id = auth.uid());

create policy profiles_update_own on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- No insert/delete policies: rows are managed by the sign-up trigger and
-- account deletion, not by clients.

-- admin_roles ----------------------------------------------------------------
create policy admin_roles_select_own on public.admin_roles
  for select using (user_id = auth.uid());

-- No insert/update/delete policies: the project owner grants admins via SQL.

-- hackathons -----------------------------------------------------------------
create policy hackathons_select_published_or_admin on public.hackathons
  for select using (status = 'published' or public.is_admin());

create policy hackathons_insert_admin on public.hackathons
  for insert with check (public.is_admin());

create policy hackathons_update_admin on public.hackathons
  for update using (public.is_admin()) with check (public.is_admin());

-- No delete policy: unpublishing preserves memberships.

-- hackathon_memberships --------------------------------------------------------
create policy memberships_select_own on public.hackathon_memberships
  for select using (user_id = auth.uid() or public.is_admin());

create policy memberships_insert_own_joinable on public.hackathon_memberships
  for insert with check (
    user_id = auth.uid()
    and public.is_hackathon_joinable(hackathon_id)
  );

-- No update or delete policies: a membership can be created and read, not
-- edited or removed by clients (leaving is not part of this stage).

-- Explicit least-privilege table grants ---------------------------------------
--
-- Supabase's default privileges grant ALL table privileges to anon and
-- authenticated on public tables. Row Level Security already blocks row access,
-- but TRUNCATE is not row-level filtered and any path that bypasses RLS would
-- inherit the defaults, so they are revoked (from PUBLIC too) and replaced with
-- exactly what the policies above require. Row-level gating (who sees or changes
-- which row) remains entirely with RLS and is_admin(); these grants only decide
-- whether a role may reach a table at all.

grant usage on schema public to anon, authenticated;

revoke all on public.profiles, public.admin_roles,
              public.hackathons, public.hackathon_memberships
  from public, anon, authenticated;

-- Listings: published hackathons are public, so both signed-out visitors (anon)
-- and signed-in users (authenticated) get read access. RLS limits both to
-- published rows; drafts are admin-only.
grant select on public.hackathons to anon, authenticated;

-- Listing management: insert and update are admin-only at the row level
-- (is_admin() in the policies above), and only an authenticated session can
-- ever pass that check — so anon receives no write privilege at all.
grant insert, update on public.hackathons to authenticated;

-- Memberships: participants read their own rows and join hackathons themselves
-- (RLS-enforced: user_id = auth.uid(), joinable event only). No update, no
-- delete — the policies provide none.
grant select, insert on public.hackathon_memberships to authenticated;

-- Profiles: owners read and edit their own row (RLS-enforced). Rows are created
-- by the sign-up trigger (which runs as its SECURITY DEFINER owner, unaffected
-- by these grants), never by clients — so no insert privilege.
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Admin roles: users can check their own row only (RLS-enforced). No write
-- privilege of any kind: admin cannot be granted through the app.
grant select on public.admin_roles to authenticated;
