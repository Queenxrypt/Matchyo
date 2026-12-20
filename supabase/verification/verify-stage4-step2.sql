-- Matchyo Stage 4 Step 2 verification (migration 0006 on top of applied 0005).
--
-- READ-ONLY: the whole file is ONE SELECT statement (WITH ... SELECT) against
-- system catalogs. Nothing is inserted, updated, deleted, altered or dropped.
-- Safe to run any time in the Supabase SQL Editor.
--
-- One execution returns ONE result set with 25 rows, each with the columns
-- item, expected, actual, status:
--   1. (6 rows)  The six extraction columns on public.interviews exist with
--      the expected types, nullability and defaults.
--   2. (2 rows)  Both extraction CHECK constraints exist, are validated
--      (enabled) and reference the expected columns.
--   3. (3 rows)  The three new functions exist with their exact signatures,
--      each exactly once (no accidental overloads).
--   4. (3 rows)  All three functions are SECURITY DEFINER with an empty
--      search_path.
--   5. (3 rows)  EXECUTE privileges: authenticated yes; anon and PUBLIC no.
--   6. (5 rows)  public.participant_profile_status(uuid) is unchanged from
--      0005: same signature, same 11-column return structure, SECURITY
--      DEFINER, empty search_path, authenticated-only EXECUTE.
--   7a. (1 row)   No INSERT/UPDATE/DELETE/TRUNCATE on the Stage 4 tables is
--      granted to PUBLIC, anon or authenticated (PASS/FAIL).
--   7b. (1 row)   Administrative write privileges (postgres, service_role)
--      reported separately as INFO, never a failure.
--   7c. (1 row)   Any other grantee with write privileges, reported as INFO
--      for review, never a failure.
--
-- Checks 1-6 return explicit PASS or FAIL rows even when an expected object
-- is missing (left joins and aggregates over empty sets always yield rows).

with
-- expected values ---------------------------------------------------------------
c1_columns(column_name, data_type, is_nullable, column_default) as (
  values
    ('extraction_completed_at',    'timestamp with time zone', 'YES', null::text),
    ('extraction_claimed_at',     'timestamp with time zone', 'YES', null::text),
    ('extraction_claim_expires_at','timestamp with time zone','YES', null::text),
    ('extraction_claim_token',    'uuid',                     'YES', null::text),
    ('extraction_attempts',       'integer',                  'NO',  '0'::text),
    ('extraction_last_attempt_at','timestamp with time zone', 'YES', null::text)
),
c2_constraints(conname, fragment) as (
  values
    ('interviews_extraction_attempts_nonnegative', 'extraction_attempts'),
    ('interviews_extraction_claim_pair',            'extraction_claim_token')
),
fns(proname, argtypes) as (
  values
    ('extraction_claim',    'uuid'),
    ('extraction_complete','uuid, uuid, text[], text[], text, text[], text, text'),
    ('extraction_fail',    'uuid, uuid')
),

-- shared lookups -----------------------------------------------------------------
name_counts as (
  select p.proname, count(*)::int as cnt
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('extraction_claim', 'extraction_complete', 'extraction_fail')
  group by p.proname
),
status_fn as (
  select p.oid, p.prosecdef, p.proconfig, p.proargnames, p.proargmodes,
         pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'participant_profile_status'
),
status_out_cols as (
  select string_agg(x.name, ', ' order by x.ord) as names
  from status_fn,
       unnest(status_fn.proargnames, status_fn.proargmodes) with ordinality as x(name, mode, ord)
  where x.mode in ('o', 't')
),
write_grants as (
  select grantee, privilege_type, table_name
  from information_schema.table_privileges
  where table_schema = 'public'
    and table_name in ('interviews', 'interview_messages', 'participant_profiles')
    and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
),

-- 1) extraction columns ----------------------------------------------------------
check1 as (
  select
    '1. column ' || e.column_name as item,
    format('%s, %s, default %s',
           e.data_type,
           case when e.is_nullable = 'YES' then 'nullable' else 'NOT NULL' end,
           coalesce(e.column_default, 'none')) as expected,
    case when c.column_name is null then 'MISSING'
         else format('%s, %s, default %s',
                      c.data_type,
                      case when c.is_nullable = 'YES' then 'nullable' else 'NOT NULL' end,
                      coalesce(c.column_default, 'none')) end as actual,
    case
      when c.column_name is not null
       and c.data_type = e.data_type
       and c.is_nullable = e.is_nullable
       and coalesce(c.column_default, chr(31)) = coalesce(e.column_default, chr(31))
      then 'PASS' else 'FAIL'
    end as status
  from c1_columns e
  left join information_schema.columns c
    on c.table_schema = 'public'
   and c.table_name = 'interviews'
   and c.column_name = e.column_name
),

-- 2) extraction CHECK constraints --------------------------------------------------
check2 as (
  select
    '2. constraint ' || e.conname as item,
    'CHECK, validated, references ' || e.fragment as expected,
    case when c.oid is null then 'MISSING'
         else case when c.contype = 'c' then 'CHECK' else c.contype::text end
              || case when c.convalidated then ', validated' else ', NOT validated' end
              || ': ' || pg_get_constraintdef(c.oid) end as actual,
    case
      when c.oid is not null
       and c.contype = 'c'
       and c.convalidated
       and position(e.fragment in pg_get_constraintdef(c.oid)) > 0
      then 'PASS' else 'FAIL'
    end as status
  from c2_constraints e
  left join pg_constraint c
    on c.conrelid = 'public.interviews'::regclass
   and c.conname = e.conname
),

-- 3) exact function signatures (and no accidental overloads) ------------------------
check3 as (
  select
    '3. public.' || e.proname || '(' || e.argtypes || ')' as item,
    'exists exactly once with this exact signature' as expected,
    case
      when coalesce(c.cnt, 0) = 0 then 'MISSING'
      when coalesce(c.cnt, 0) > 1 then 'FOUND ' || c.cnt || ' OVERLOADS'
      when to_regprocedure('public.' || e.proname || '(' || e.argtypes || ')') is not null then 'found exactly once'
      else 'signature mismatch'
    end as actual,
    case
      when to_regprocedure('public.' || e.proname || '(' || e.argtypes || ')') is not null
       and coalesce(c.cnt, 0) = 1
      then 'PASS' else 'FAIL'
    end as status
  from fns e
  left join name_counts c on c.proname = e.proname
),

-- 4) SECURITY DEFINER with an empty search_path ------------------------------------
check4 as (
  select
    '4. public.' || e.proname as item,
    'SECURITY DEFINER, search_path="" (empty)' as expected,
    case when p.oid is null then 'MISSING'
         else case when p.prosecdef then 'SECURITY DEFINER' else 'SECURITY INVOKER' end
              || ', ' || coalesce(array_to_string(p.proconfig, ', '), 'no config') end as actual,
    case
      when p.oid is not null
       and p.prosecdef
       and 'search_path=""' = any(p.proconfig)
      then 'PASS' else 'FAIL'
    end as status
  from fns e
  left join pg_proc p
    on p.oid = to_regprocedure('public.' || e.proname || '(' || e.argtypes || ')')
),

-- 5) EXECUTE privileges on the three new functions ---------------------------------
-- Guarded so a missing function yields an explicit MISSING/FAIL row instead
-- of an error (has_function_privilege can raise for nonexistent functions).
check5 as (
  select
    '5. execute on public.' || e.proname as item,
    'authenticated: yes; anon: no; PUBLIC: no' as expected,
    case when to_regprocedure('public.' || e.proname || '(' || e.argtypes || ')') is null then 'MISSING'
         else format('authenticated: %s; anon: %s; PUBLIC: %s',
                      has_function_privilege('authenticated', 'public.' || e.proname || '(' || e.argtypes || ')', 'EXECUTE'),
                      has_function_privilege('anon',        'public.' || e.proname || '(' || e.argtypes || ')', 'EXECUTE'),
                      has_function_privilege('public',      'public.' || e.proname || '(' || e.argtypes || ')', 'EXECUTE')) end as actual,
    case
      when to_regprocedure('public.' || e.proname || '(' || e.argtypes || ')') is null then 'FAIL'
      when has_function_privilege('authenticated', 'public.' || e.proname || '(' || e.argtypes || ')', 'EXECUTE')
       and not has_function_privilege('anon',     'public.' || e.proname || '(' || e.argtypes || ')', 'EXECUTE')
       and not has_function_privilege('public',  'public.' || e.proname || '(' || e.argtypes || ')', 'EXECUTE')
      then 'PASS' else 'FAIL'
    end as status
  from fns e
),

-- 6) participant_profile_status unchanged from migration 0005 -----------------------
check6 as (
  select
    item,
    expected,
    actual,
    case when ok then 'PASS' else 'FAIL' end as status
  from (
    select
      '6a. participant_profile_status signature' as item,
      'exactly one function, exact signature public.participant_profile_status(uuid)' as expected,
      format('%s function(s) named participant_profile_status, exact signature %s',
             (select count(*) from status_fn),
             case when to_regprocedure('public.participant_profile_status(uuid)') is not null
                  then 'present' else 'absent' end) as actual,
      (select count(*) = 1 from status_fn)
        and to_regprocedure('public.participant_profile_status(uuid)') is not null as ok
    union all
    select
      '6b. participant_profile_status return structure (0005)' as item,
      'membership_id, user_id, hackathon_id, interview_status, interview_current_core_index, '
        || 'interview_follow_ups_used, interview_completed_at, profile_status, profile_extracted_at, '
        || 'profile_edited_at, profile_confirmed_at' as expected,
      coalesce((select names from status_out_cols), 'MISSING') as actual,
      coalesce((select names from status_out_cols), '') = (
        'membership_id, user_id, hackathon_id, interview_status, interview_current_core_index, '
        || 'interview_follow_ups_used, interview_completed_at, profile_status, profile_extracted_at, '
        || 'profile_edited_at, profile_confirmed_at') as ok
    union all
    select
      '6c. participant_profile_status security' as item,
      'SECURITY DEFINER' as expected,
      case when (select prosecdef from status_fn limit 1) then 'SECURITY DEFINER' else 'SECURITY INVOKER' end as actual,
      coalesce((select prosecdef from status_fn limit 1), false) as ok
    union all
    select
      '6d. participant_profile_status search_path' as item,
      'search_path="" (empty)' as expected,
      coalesce((select array_to_string(proconfig, ', ') from status_fn limit 1), 'no config') as actual,
      coalesce((select 'search_path=""' = any(proconfig) from status_fn limit 1), false) as ok
    union all
    select
      '6e. participant_profile_status execute privileges' as item,
      'authenticated: yes; anon: no; PUBLIC: no' as expected,
      case when to_regprocedure('public.participant_profile_status(uuid)') is null then 'MISSING'
           else format('authenticated: %s; anon: %s; PUBLIC: %s',
                        has_function_privilege('authenticated', 'public.participant_profile_status(uuid)', 'EXECUTE'),
                        has_function_privilege('anon',        'public.participant_profile_status(uuid)', 'EXECUTE'),
                        has_function_privilege('public',      'public.participant_profile_status(uuid)', 'EXECUTE')) end as actual,
      case when to_regprocedure('public.participant_profile_status(uuid)') is null then false
           when has_function_privilege('authenticated', 'public.participant_profile_status(uuid)', 'EXECUTE')
             and not has_function_privilege('anon',   'public.participant_profile_status(uuid)', 'EXECUTE')
             and not has_function_privilege('public', 'public.participant_profile_status(uuid)', 'EXECUTE')
           then true else false end as ok
  ) arms
),

-- 7) direct write privileges on the Stage 4 tables ----------------------------------
-- Writes go only through the SECURITY DEFINER transition functions.
-- Administrative roles (postgres, service_role) are expected to hold write
-- privileges as owner/superuser and are reported separately (INFO), never
-- counted as failures. Only INSERT/UPDATE/DELETE/TRUNCATE granted to PUBLIC,
-- anon or authenticated is unexpected: each such grant names the grantee,
-- privilege and table and fails the check.
check7a as (
  select
    '7a. unexpected write privileges (PUBLIC/anon/authenticated)' as item,
    'none' as expected,
    case when count(*) = 0 then 'none found'
         else string_agg(format('%s: %s on %s', grantee, privilege_type, table_name), '; '
                          order by table_name, grantee, privilege_type) end as actual,
    case when count(*) = 0 then 'PASS' else 'FAIL' end as status
  from write_grants
  where grantee in ('PUBLIC', 'anon', 'authenticated')
),
check7b as (
  select
    '7b. expected administrative write privileges (postgres/service_role)' as item,
    'reported separately, never a failure' as expected,
    case when count(*) = 0 then 'none found'
         else string_agg(format('%s: %s on %s', grantee, privilege_type, table_name), '; '
                          order by table_name, grantee, privilege_type) end as actual,
    'INFO' as status
  from write_grants
  where grantee in ('postgres', 'service_role')
),
check7c as (
  select
    '7c. any other grantee with direct write privileges' as item,
    'none expected; any such grant is reported for review' as expected,
    case when count(*) = 0 then 'none found'
         else string_agg(format('%s: %s on %s', grantee, privilege_type, table_name), '; '
                          order by table_name, grantee, privilege_type) end as actual,
    'INFO' as status
  from write_grants
  where grantee not in ('PUBLIC', 'anon', 'authenticated', 'postgres', 'service_role')
)

-- one result set --------------------------------------------------------------------
select item, expected, actual, status from check1
union all
select item, expected, actual, status from check2
union all
select item, expected, actual, status from check3
union all
select item, expected, actual, status from check4
union all
select item, expected, actual, status from check5
union all
select item, expected, actual, status from check6
union all
select item, expected, actual, status from check7a
union all
select item, expected, actual, status from check7b
union all
select item, expected, actual, status from check7c
order by item;
