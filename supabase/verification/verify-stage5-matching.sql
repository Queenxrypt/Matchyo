-- Matchyo Stage 5 verification (migration 0008 on top of applied 0001-0007).
--
-- READ-ONLY: the whole file is ONE SELECT statement (WITH ... SELECT) against
-- system catalogs. Nothing is inserted, updated, deleted, altered or dropped.
-- Safe to run any time in the Supabase SQL Editor.
--
-- One execution returns ONE result set with 12 rows (item, expected, actual,
-- status), in check order. Every row is PASS or FAIL, even when the function
-- is missing.
--   1. public.matching_candidates(uuid) exists exactly once.
--   2. It is SECURITY DEFINER with an empty search_path.
--   3. It is STABLE (read-only).
--   4. EXECUTE: authenticated yes; anon no; PUBLIC no.
--   5. Its result columns are exactly the matching fields (no user_id,
--      email, membership_id or transcript data).
--   6. participant_profiles still has RLS enabled and exactly one policy,
--      the owner-only SELECT policy from 0005 (matching added no policy).
--   7. profiles still has RLS enabled with its owner-only policies from 0004.
--   8. PUBLIC, anon and authenticated hold no INSERT/UPDATE/DELETE/TRUNCATE
--      on participant_profiles.
--   9. PUBLIC and anon hold no SELECT on participant_profiles or profiles.
--      Checks 8 and 9 use two independent signals, both required to pass:
--        a) the explicit grants, read directly from the table ACL
--           (pg_class.relacl) AND every column ACL (pg_attribute.attacl) via
--           aclexplode(); grantee OID 0 is the PUBLIC pseudo-role, so PUBLIC,
--           anon and authenticated grants are all listed by name;
--        b) the effective privileges of anon and authenticated
--           (has_table_privilege / has_any_column_privilege), which also count
--           privileges inherited through PUBLIC or role membership.
--      Unlike information_schema.table_privileges, neither depends on which
--      role runs the query.
--  10. The function is owned by postgres (the table owner), so it reads the
--      tables as intended; a role subject to RLS would silently return nothing.
--  11. RLS is still enabled on hackathon_memberships and hackathons, which
--      the matching endpoint reads under the caller's session.
--  12. The function returns a set of rows (RETURNS TABLE), not a single row.

with
fn as (
  select p.oid, p.prosecdef, p.proconfig, p.provolatile, p.proargnames, p.proargmodes,
         p.proretset, pg_get_userbyid(p.proowner) as owner_name
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'matching_candidates'
),
fn_out_cols as (
  select string_agg(x.name, ', ' order by x.ord) as names
  from fn,
       unnest(fn.proargnames, fn.proargmodes) with ordinality as x(name, mode, ord)
  where x.mode in ('o', 't')
),
sig as (
  select to_regprocedure('public.matching_candidates(uuid)') as oid
),
pp_policies as (
  select policyname, cmd
  from pg_policies
  where schemaname = 'public' and tablename = 'participant_profiles'
),
pr_policies as (
  select policyname, cmd
  from pg_policies
  where schemaname = 'public' and tablename = 'profiles'
),
-- Explicit grants on the two profile tables, read straight from their ACLs at
-- table level and column level. aclexplode() reports grantee OID 0 for the
-- PUBLIC pseudo-role. A NULL table ACL means the built-in default (owner only),
-- expanded with acldefault() so it is inspected the same way.
acl_grants as (
  select c.relname::text as table_name,
         null::text as column_name,
         case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee)::text end as grantee,
         a.privilege_type
  from pg_class c
  cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
  where c.oid in ('public.participant_profiles'::regclass, 'public.profiles'::regclass)
  union all
  select c.relname::text,
         att.attname::text,
         case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee)::text end,
         a.privilege_type
  from pg_class c
  join pg_attribute att
    on att.attrelid = c.oid and att.attnum > 0 and not att.attisdropped and att.attacl is not null
  cross join lateral aclexplode(att.attacl) a
  where c.oid in ('public.participant_profiles'::regclass, 'public.profiles'::regclass)
),
bad_write_grants as (
  select format('%s: %s on %s%s', grantee, privilege_type, table_name,
                coalesce('.' || column_name, '')) as grant_text
  from acl_grants
  where table_name = 'participant_profiles'
    and grantee in ('PUBLIC', 'anon', 'authenticated')
    and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
),
bad_read_grants as (
  select format('%s: SELECT on %s%s', grantee, table_name, coalesce('.' || column_name, '')) as grant_text
  from acl_grants
  where table_name in ('participant_profiles', 'profiles')
    and grantee in ('PUBLIC', 'anon')
    and privilege_type = 'SELECT'
),
-- Effective privileges (includes anything inherited through PUBLIC or role
-- membership; column-level grants included via has_any_column_privilege).
effective as (
  select
    has_table_privilege('anon', 'public.participant_profiles', 'DELETE, TRUNCATE')
      or has_any_column_privilege('anon', 'public.participant_profiles', 'INSERT, UPDATE') as anon_writes_pp,
    has_table_privilege('authenticated', 'public.participant_profiles', 'DELETE, TRUNCATE')
      or has_any_column_privilege('authenticated', 'public.participant_profiles', 'INSERT, UPDATE') as auth_writes_pp,
    has_any_column_privilege('anon', 'public.participant_profiles', 'SELECT') as anon_reads_pp,
    has_any_column_privilege('anon', 'public.profiles', 'SELECT') as anon_reads_pr
),
checks as (
  select
    '1. public.matching_candidates(uuid) signature' as item,
    'exists exactly once with this exact signature' as expected,
    format('%s function(s) named matching_candidates; exact signature %s',
           (select count(*) from fn),
           case when (select oid from sig) is not null then 'present' else 'absent' end) as actual,
    (select count(*) = 1 from fn) and (select oid from sig) is not null as ok
  union all
  select
    '2. matching_candidates security',
    'SECURITY DEFINER, search_path="" (empty)',
    case when not exists (select 1 from fn) then 'MISSING'
         else (select case when prosecdef then 'SECURITY DEFINER' else 'SECURITY INVOKER' end
                      || ', ' || coalesce(array_to_string(proconfig, ', '), 'no config') from fn limit 1) end,
    coalesce((select prosecdef and 'search_path=""' = any(proconfig) from fn limit 1), false)
  union all
  select
    '3. matching_candidates volatility',
    'STABLE',
    coalesce((select case provolatile when 's' then 'STABLE' when 'i' then 'IMMUTABLE' else 'VOLATILE' end
              from fn limit 1), 'MISSING'),
    coalesce((select provolatile = 's' from fn limit 1), false)
  union all
  select
    '4. execute on matching_candidates',
    'authenticated: yes; anon: no; PUBLIC: no',
    case when (select oid from sig) is null then 'MISSING'
         else format('authenticated: %s; anon: %s; PUBLIC: %s',
                     has_function_privilege('authenticated', 'public.matching_candidates(uuid)', 'EXECUTE'),
                     has_function_privilege('anon', 'public.matching_candidates(uuid)', 'EXECUTE'),
                     has_function_privilege('public', 'public.matching_candidates(uuid)', 'EXECUTE')) end,
    case when (select oid from sig) is null then false
         else has_function_privilege('authenticated', 'public.matching_candidates(uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'public.matching_candidates(uuid)', 'EXECUTE')
          and not has_function_privilege('public', 'public.matching_candidates(uuid)', 'EXECUTE') end
  union all
  select
    '5. matching_candidates result columns',
    'profile_id, display_name, skills, project_interests, experience_summary, preferred_roles, '
      || 'hackathon_goal, teammate_preferences, confirmed_at',
    coalesce((select names from fn_out_cols), 'MISSING'),
    coalesce((select names from fn_out_cols), '') =
      'profile_id, display_name, skills, project_interests, experience_summary, preferred_roles, '
      || 'hackathon_goal, teammate_preferences, confirmed_at'
  union all
  select
    '6. participant_profiles RLS and policies',
    'RLS enabled; exactly one policy: participant_profiles_select_own (SELECT)',
    format('RLS %s; policies: %s',
           case when (select relrowsecurity from pg_class where oid = 'public.participant_profiles'::regclass)
                then 'enabled' else 'DISABLED' end,
           coalesce((select string_agg(policyname || ' (' || cmd || ')', ', ' order by policyname) from pp_policies), 'none')),
    (select relrowsecurity from pg_class where oid = 'public.participant_profiles'::regclass)
      and (select count(*) from pp_policies) = 1
      and exists (select 1 from pp_policies where policyname = 'participant_profiles_select_own' and cmd = 'SELECT')
  union all
  select
    '7. profiles RLS and policies',
    'RLS enabled; exactly profiles_select_own (SELECT) and profiles_update_own (UPDATE)',
    format('RLS %s; policies: %s',
           case when (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass)
                then 'enabled' else 'DISABLED' end,
           coalesce((select string_agg(policyname || ' (' || cmd || ')', ', ' order by policyname) from pr_policies), 'none')),
    (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass)
      and (select count(*) from pr_policies) = 2
      and exists (select 1 from pr_policies where policyname = 'profiles_select_own' and cmd = 'SELECT')
      and exists (select 1 from pr_policies where policyname = 'profiles_update_own' and cmd = 'UPDATE')
  union all
  select
    '8. write privileges on participant_profiles (PUBLIC/anon/authenticated)',
    'no explicit grant (table or column ACL); no effective write for anon or authenticated',
    format('explicit grants: %s; effective: anon %s, authenticated %s',
           coalesce((select string_agg(grant_text, '; ' order by grant_text) from bad_write_grants), 'none'),
           case when (select anon_writes_pp from effective) then 'CAN WRITE' else 'none' end,
           case when (select auth_writes_pp from effective) then 'CAN WRITE' else 'none' end),
    not exists (select 1 from bad_write_grants)
      and not (select anon_writes_pp from effective)
      and not (select auth_writes_pp from effective)
  union all
  select
    '9. PUBLIC/anon read access to participant_profiles and profiles',
    'no explicit SELECT grant (table or column ACL); no effective read for anon',
    format('explicit grants: %s; effective: anon participant_profiles %s, anon profiles %s',
           coalesce((select string_agg(grant_text, '; ' order by grant_text) from bad_read_grants), 'none'),
           case when (select anon_reads_pp from effective) then 'CAN READ' else 'none' end,
           case when (select anon_reads_pr from effective) then 'CAN READ' else 'none' end),
    not exists (select 1 from bad_read_grants)
      and not (select anon_reads_pp from effective)
      and not (select anon_reads_pr from effective)
  union all
  select
    '10. matching_candidates owner',
    'postgres',
    coalesce((select owner_name from fn limit 1), 'MISSING'),
    coalesce((select owner_name = 'postgres' from fn limit 1), false)
  union all
  select
    '11. RLS on hackathon_memberships and hackathons',
    'enabled on both',
    format('hackathon_memberships: %s; hackathons: %s',
           case when (select relrowsecurity from pg_class where oid = 'public.hackathon_memberships'::regclass)
                then 'enabled' else 'DISABLED' end,
           case when (select relrowsecurity from pg_class where oid = 'public.hackathons'::regclass)
                then 'enabled' else 'DISABLED' end),
    (select relrowsecurity from pg_class where oid = 'public.hackathon_memberships'::regclass)
      and (select relrowsecurity from pg_class where oid = 'public.hackathons'::regclass)
  union all
  select
    '12. matching_candidates return shape',
    'returns a set of rows (RETURNS TABLE)',
    coalesce((select case when proretset then 'set of rows' else 'single value' end from fn limit 1), 'MISSING'),
    coalesce((select proretset from fn limit 1), false)
)
select item, expected, actual, case when ok then 'PASS' else 'FAIL' end as status
from checks
-- Numeric order (1..12), not text order ("10" would sort before "2").
order by split_part(item, '.', 1)::int;
