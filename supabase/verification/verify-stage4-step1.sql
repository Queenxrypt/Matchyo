-- Matchyo Stage 4 Step 1 verification (migration 0005).
--
-- READ-ONLY: every statement below is a SELECT against system catalogs. It
-- inserts nothing, changes nothing and is safe to run at any time in the
-- Supabase SQL Editor. Run the whole file and compare the output with the
-- expectations noted under each check.

-- 1) Table columns -------------------------------------------------------------
-- Expect three tables with the columns defined in 0005:
--   interviews (8): id, membership_id, status, current_core_index,
--     follow_ups_used, started_at, completed_at, updated_at
--   interview_messages (8): id, interview_id, sequence_number, role,
--     core_index, follow_up_index, content, created_at
--   participant_profiles (14): id, membership_id, interview_id, status,
--     skills, project_interests, experience_summary, preferred_roles,
--     hackathon_goal, teammate_preferences, extracted_at, edited_at,
--     confirmed_at, updated_at
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('interviews', 'interview_messages', 'participant_profiles')
order by table_name, ordinal_position;

-- 2) Constraints ---------------------------------------------------------------
-- Expect primary keys, the unique(membership_id) on interviews and
-- participant_profiles, unique(interview_id, sequence_number) on
-- interview_messages, the status/role/range/length checks, and the
-- foreign keys with on delete cascade.
select conrelid::regclass as table_name, conname, contype, pg_get_constraintdef(oid) as definition
from pg_constraint
where connamespace = 'public'::regnamespace
  and conrelid::regclass::text in ('interviews', 'interview_messages', 'participant_profiles')
order by conrelid::regclass::text, conname;

-- 3) Indexes and triggers ------------------------------------------------------
-- Expect the unique-constraint indexes (including the one backing
-- unique(interview_id, sequence_number)) and the two set_updated_at triggers
-- on interviews and participant_profiles (none on interview_messages).
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in ('interviews', 'interview_messages', 'participant_profiles')
order by tablename, indexname;

select event_object_table as table_name, trigger_name, action_timing, event_manipulation
from information_schema.triggers
where trigger_schema = 'public'
  and event_object_table in ('interviews', 'interview_messages', 'participant_profiles')
order by event_object_table, trigger_name;

-- 4) Function ownership, SECURITY DEFINER and search_path ----------------------
-- Expect for the eight public functions:
--   security = DEFINER, config = {"search_path=\"\""}, owner = a role that
--   bypasses RLS (postgres / supabase_admin in Supabase).
-- Expect for profile_fields_valid:
--   security = INVOKER, config = {"search_path=\"\""}.
select p.proname,
       pg_get_userbyid(p.proowner) as owner,
       case when p.prosecdef then 'DEFINER' else 'INVOKER' end as security,
       coalesce(p.proconfig::text, 'null') as config
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('interview_start', 'interview_append_answer', 'interview_append_question',
                    'interview_complete', 'profile_upsert_draft', 'profile_edit',
                    'profile_confirm', 'participant_profile_status', 'profile_fields_valid')
order by p.proname;

-- 5) Function EXECUTE privileges ------------------------------------------------
-- Expect exactly one row per public function: grantee = authenticated,
-- privilege_type = EXECUTE (the eight functions), and NO rows for
-- profile_fields_valid. No PUBLIC or anon rows anywhere.
select routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema = 'public'
  and routine_name in ('interview_start', 'interview_append_answer', 'interview_append_question',
                       'interview_complete', 'profile_upsert_draft', 'profile_edit',
                       'profile_confirm', 'participant_profile_status', 'profile_fields_valid')
order by routine_name, grantee;

-- 6) Table privileges -----------------------------------------------------------
-- Expect for each of the three tables: SELECT -> authenticated only.
-- No anon rows and no INSERT/UPDATE/DELETE/TRUNCATE rows for any role.
select table_name, grantee, privilege_type
from information_schema.table_privileges
where table_schema = 'public'
  and table_name in ('interviews', 'interview_messages', 'participant_profiles')
order by table_name, grantee, privilege_type;

-- 7) RLS enabled status and policies --------------------------------------------
-- Expect rowsecurity = true for all three tables, and exactly three SELECT
-- policies:
--   interviews_select_own_or_admin     (owner via membership, or is_admin())
--   interview_messages_select_own      (owner via interview -> membership only)
--   participant_profiles_select_own    (owner via membership only)
-- No INSERT/UPDATE/DELETE policies on any of the three tables.
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('interviews', 'interview_messages', 'participant_profiles')
order by tablename;

select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('interviews', 'interview_messages', 'participant_profiles')
order by tablename, policyname;
