-- Matchyo migration 0005: event-specific AI interviews and participant profiles.
--
-- Creates:
--   interviews            one structured interview per hackathon membership.
--   interview_messages    one row per question and answer, in order.
--   participant_profiles  the extracted, participant-confirmed profile per membership.
--
-- Design rules (Stage 4 architecture, approved 2026-12-19):
--   * Clients never write these tables directly. Every write goes through the
--     SECURITY DEFINER transition functions below, which are the only code that
--     can change interview progress, messages or profile status. Each function
--     verifies ownership against auth.uid() itself, and runs with an empty
--     search_path, touching only explicitly qualified objects.
--   * The state machine (one question at a time, at most two follow-ups per
--     core question, six core questions, ordered messages) is enforced here in
--     the database, never in the frontend or the model output.
--   * interview_start() atomically creates the interview AND its first core
--     question; interview_append_question() always requires a preceding
--     answer, so there is no state where an interview exists without a pending
--     question.
--   * Every message carries a per-interview sequence_number, unique on
--     (interview_id, sequence_number) and assigned while the interview row
--     lock is held. All latest-message checks and transcript ordering use it,
--     never timestamps: clock skew or a waiting transaction can never reorder
--     a transcript. created_at is a display timestamp only.
--   * participant_profiles and interview_messages are readable by their owner
--     only. Administrators monitor completion through the is_admin()-gated
--     participant_profile_status() function, which exposes statuses and
--     timestamps, never profile content or interview transcripts. The
--     interviews table itself carries only progress metadata, so admins may
--     read it directly.

create table if not exists public.interviews (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null unique
    references public.hackathon_memberships (id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  -- Which of the six core questions (0-5) the participant is currently on.
  current_core_index int not null default 0 check (current_core_index between 0 and 5),
  -- Follow-ups already asked for the current core question (max two).
  follow_ups_used int not null default 0 check (follow_ups_used between 0 and 2),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.interviews is
  'Structured interview for one hackathon membership. All progress writes go through the interview_* transition functions.';

create trigger interviews_set_updated_at
  before update on public.interviews
  for each row execute function public.set_updated_at();

create table if not exists public.interview_messages (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references public.interviews (id) on delete cascade,
  -- Assigned while the interview row lock is held; gaps are impossible and the
  -- pair is unique, so this is the authoritative transcript order.
  sequence_number int not null check (sequence_number >= 1),
  role text not null check (role in ('question', 'answer')),
  core_index int not null check (core_index between 0 and 5),
  -- 0 = the core question itself; 1-2 = follow-ups to that core question.
  follow_up_index int not null default 0 check (follow_up_index between 0 and 2),
  content text not null check (char_length(content) between 1 and 8000),
  -- Display timestamp only; never used for ordering (see the header rules).
  created_at timestamptz not null default clock_timestamp(),
  unique (interview_id, sequence_number)
);

comment on table public.interview_messages is
  'Interview transcript: one row per question or answer, ordered by sequence_number. Owner-readable only, never admin-readable.';

create table if not exists public.participant_profiles (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null unique
    references public.hackathon_memberships (id) on delete cascade,
  interview_id uuid not null references public.interviews (id),
  status text not null default 'draft' check (status in ('draft', 'confirmed')),
  skills text[] not null default '{}' check (cardinality(skills) <= 10),
  project_interests text[] not null default '{}' check (cardinality(project_interests) <= 10),
  experience_summary text not null default '' check (char_length(experience_summary) <= 2000),
  preferred_roles text[] not null default '{}' check (cardinality(preferred_roles) <= 10),
  hackathon_goal text not null default '' check (char_length(hackathon_goal) <= 2000),
  teammate_preferences text not null default '' check (char_length(teammate_preferences) <= 2000),
  extracted_at timestamptz,
  edited_at timestamptz,
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.participant_profiles is
  'Event-specific participant profile extracted from the interview, confirmed by its owner. Drafts and confirmed rows are owner-readable only; admins see status via participant_profile_status().';

create trigger participant_profiles_set_updated_at
  before update on public.participant_profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- transitions

-- Internal field validator shared by the profile transition functions.
-- Executable by no client role (Postgres grants EXECUTE to PUBLIC by default;
-- this is revoked in the grants section).
create or replace function public.profile_fields_valid(
  p_skills text[],
  p_project_interests text[],
  p_experience_summary text,
  p_preferred_roles text[],
  p_hackathon_goal text,
  p_teammate_preferences text
)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_skills is null or p_project_interests is null or p_experience_summary is null
     or p_preferred_roles is null or p_hackathon_goal is null or p_teammate_preferences is null then
    return false;
  end if;
  if char_length(p_experience_summary) > 2000
     or char_length(p_hackathon_goal) > 2000
     or char_length(p_teammate_preferences) > 2000 then
    return false;
  end if;
  -- Every array item: 1-80 characters, not blank.
  if exists (
    select 1
    from unnest(p_skills || p_project_interests || p_preferred_roles) as item
    where char_length(item) > 80 or char_length(btrim(item)) = 0
  ) then
    return false;
  end if;
  return true;
end;
$$;

-- Creates the interview and its first core question in one atomic transaction.
-- Idempotent: a repeat call (retry, double-click, or a concurrent start that
-- loses the race on unique(membership_id)) returns the existing interview id.
create or replace function public.interview_start(
  p_membership_id uuid,
  p_first_question text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_interview_id uuid;
begin
  if v_user_id is null then
    raise exception 'interview_start: no authenticated user' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.hackathon_memberships m
    where m.id = p_membership_id and m.user_id = v_user_id
  ) then
    raise exception 'interview_start: membership not found for this user'
      using errcode = '42501';
  end if;
  if p_first_question is null
     or char_length(btrim(p_first_question)) = 0
     or char_length(p_first_question) > 8000 then
    raise exception 'interview_start: invalid first question' using errcode = '22023';
  end if;

  begin
    insert into public.interviews (membership_id) values (p_membership_id)
    returning id into v_interview_id;
  exception
    when unique_violation then
      select i.id into v_interview_id
      from public.interviews i
      where i.membership_id = p_membership_id;
  end;

  -- Serialise with any concurrent start on the same interview row before
  -- assigning the first sequence number.
  perform 1 from public.interviews i where i.id = v_interview_id for update;

  -- First question, only when none exists yet (idempotent start). With no
  -- messages present, the next sequence number is 1 by definition.
  if not exists (
    select 1 from public.interview_messages im where im.interview_id = v_interview_id
  ) then
    insert into public.interview_messages (interview_id, sequence_number, role, core_index, follow_up_index, content)
    values (v_interview_id, 1, 'question', 0, 0, p_first_question);
  end if;

  return v_interview_id;
end;
$$;

-- Records one answer. The question being answered must be the interview's most
-- recent message: replays, double submits and concurrent requests fail this
-- check cleanly instead of duplicating an answer or skipping ahead.
create or replace function public.interview_append_answer(
  p_interview_id uuid,
  p_question_message_id uuid,
  p_content text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_interview public.interviews;
  v_last public.interview_messages;
begin
  if v_user_id is null then
    raise exception 'interview_append_answer: no authenticated user' using errcode = '42501';
  end if;

  -- Ownership check plus row lock: serialises concurrent turns on this interview.
  select i.* into v_interview
  from public.interviews i
  join public.hackathon_memberships m on m.id = i.membership_id
  where i.id = p_interview_id and m.user_id = v_user_id
  for update of i;

  if v_interview.id is null then
    raise exception 'interview_append_answer: interview not found for this user'
      using errcode = '42501';
  end if;
  if v_interview.status <> 'in_progress' then
    raise exception 'interview_append_answer: interview is not in progress'
      using errcode = '22023';
  end if;
  if p_question_message_id is null then
    raise exception 'interview_append_answer: missing question id' using errcode = '22023';
  end if;
  if p_content is null or char_length(btrim(p_content)) = 0 or char_length(p_content) > 8000 then
    raise exception 'interview_append_answer: invalid answer' using errcode = '22023';
  end if;

  select * into v_last
  from public.interview_messages im
  where im.interview_id = p_interview_id
  order by im.sequence_number desc
  limit 1;

  if v_last.id is null or v_last.id <> p_question_message_id or v_last.role <> 'question' then
    raise exception 'interview_append_answer: that question is not the pending question'
      using errcode = '22023';
  end if;

  insert into public.interview_messages (interview_id, sequence_number, role, core_index, follow_up_index, content)
  values (p_interview_id, v_last.sequence_number + 1, 'answer', v_last.core_index, v_last.follow_up_index, p_content);
end;
$$;

-- Appends the next question and advances progress. Either the next follow-up
-- for the current core question (follow_up_index = follow_ups_used + 1, capped
-- at 2 by the callers' checks and this validation) or the next core question
-- (follow_up_index = 0, core_index = current + 1). Enforced here, so neither
-- the frontend nor the model can advance the sequence out of order.
create or replace function public.interview_append_question(
  p_interview_id uuid,
  p_core_index int,
  p_follow_up_index int,
  p_content text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_interview public.interviews;
  v_last public.interview_messages;
begin
  if v_user_id is null then
    raise exception 'interview_append_question: no authenticated user' using errcode = '42501';
  end if;

  select i.* into v_interview
  from public.interviews i
  join public.hackathon_memberships m on m.id = i.membership_id
  where i.id = p_interview_id and m.user_id = v_user_id
  for update of i;

  if v_interview.id is null then
    raise exception 'interview_append_question: interview not found for this user'
      using errcode = '42501';
  end if;
  if v_interview.status <> 'in_progress' then
    raise exception 'interview_append_question: interview is not in progress'
      using errcode = '22023';
  end if;
  if p_content is null or char_length(btrim(p_content)) = 0 or char_length(p_content) > 8000 then
    raise exception 'interview_append_question: invalid question' using errcode = '22023';
  end if;

  select * into v_last
  from public.interview_messages im
  where im.interview_id = p_interview_id
  order by im.sequence_number desc
  limit 1;

  -- A question can only follow an answer to the current core question.
  if v_last.id is null or v_last.role <> 'answer'
     or v_last.core_index <> v_interview.current_core_index then
    raise exception 'interview_append_question: no answered question to follow'
      using errcode = '22023';
  end if;

  if p_follow_up_index = 0 then
    -- Next core question.
    if p_core_index <> v_interview.current_core_index + 1 or p_core_index > 5 then
      raise exception 'interview_append_question: not the next core question'
        using errcode = '22023';
    end if;
    update public.interviews
    set current_core_index = p_core_index, follow_ups_used = 0
    where id = p_interview_id;
  else
    -- Follow-up to the current core question.
    if p_core_index <> v_interview.current_core_index
       or p_follow_up_index <> v_interview.follow_ups_used + 1 then
      raise exception 'interview_append_question: not the next follow-up'
        using errcode = '22023';
    end if;
    update public.interviews
    set follow_ups_used = p_follow_up_index
    where id = p_interview_id;
  end if;

  insert into public.interview_messages (interview_id, sequence_number, role, core_index, follow_up_index, content)
  values (p_interview_id, v_last.sequence_number + 1, 'question', p_core_index, p_follow_up_index, p_content);
end;
$$;

-- Marks the interview completed once every one of the six core questions has
-- at least one answer. Idempotent: a repeat call on a completed interview is a
-- no-op, so retries after a partial failure are safe.
create or replace function public.interview_complete(p_interview_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_interview public.interviews;
  v_core int;
begin
  if v_user_id is null then
    raise exception 'interview_complete: no authenticated user' using errcode = '42501';
  end if;

  select i.* into v_interview
  from public.interviews i
  join public.hackathon_memberships m on m.id = i.membership_id
  where i.id = p_interview_id and m.user_id = v_user_id
  for update of i;

  if v_interview.id is null then
    raise exception 'interview_complete: interview not found for this user'
      using errcode = '42501';
  end if;
  if v_interview.status = 'completed' then
    return;
  end if;

  for v_core in 0..5 loop
    if not exists (
      select 1 from public.interview_messages im
      where im.interview_id = p_interview_id
        and im.role = 'answer'
        and im.core_index = v_core
    ) then
      raise exception 'interview_complete: core question % is unanswered', v_core
        using errcode = '22023';
    end if;
  end loop;

  update public.interviews
  set status = 'completed', completed_at = now()
  where id = p_interview_id;
end;
$$;

-- Stores or refreshes the extracted profile draft. Requires a completed
-- interview that belongs to the same membership. A confirmed profile is never
-- overwritten (extraction retries happen before confirmation).
create or replace function public.profile_upsert_draft(
  p_membership_id uuid,
  p_interview_id uuid,
  p_skills text[],
  p_project_interests text[],
  p_experience_summary text,
  p_preferred_roles text[],
  p_hackathon_goal text,
  p_teammate_preferences text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_interview public.interviews;
  v_profile_id uuid;
begin
  if v_user_id is null then
    raise exception 'profile_upsert_draft: no authenticated user' using errcode = '42501';
  end if;

  select i.* into v_interview
  from public.interviews i
  join public.hackathon_memberships m on m.id = i.membership_id
  where i.id = p_interview_id
    and i.membership_id = p_membership_id
    and m.user_id = v_user_id
  for update of i;

  if v_interview.id is null then
    raise exception 'profile_upsert_draft: interview not found for this user'
      using errcode = '42501';
  end if;
  if v_interview.status <> 'completed' then
    raise exception 'profile_upsert_draft: interview is not completed' using errcode = '22023';
  end if;
  if not public.profile_fields_valid(
    p_skills, p_project_interests, p_experience_summary,
    p_preferred_roles, p_hackathon_goal, p_teammate_preferences
  ) then
    raise exception 'profile_upsert_draft: invalid profile fields' using errcode = '22023';
  end if;

  insert into public.participant_profiles (
    membership_id, interview_id, skills, project_interests, experience_summary,
    preferred_roles, hackathon_goal, teammate_preferences, extracted_at
  ) values (
    p_membership_id, p_interview_id, p_skills, p_project_interests, p_experience_summary,
    p_preferred_roles, p_hackathon_goal, p_teammate_preferences, now()
  )
  on conflict (membership_id) do update set
    interview_id = excluded.interview_id,
    skills = excluded.skills,
    project_interests = excluded.project_interests,
    experience_summary = excluded.experience_summary,
    preferred_roles = excluded.preferred_roles,
    hackathon_goal = excluded.hackathon_goal,
    teammate_preferences = excluded.teammate_preferences,
    extracted_at = now()
  where public.participant_profiles.status = 'draft'
  returning id into v_profile_id;

  if v_profile_id is null then
    raise exception 'profile_upsert_draft: profile is confirmed and cannot be re-extracted'
      using errcode = '22023';
  end if;

  return v_profile_id;
end;
$$;

-- Applies participant edits. Allowed on a draft or a confirmed profile; a
-- confirmed profile returns to draft status (out of matching eligibility until
-- reconfirmed) and its confirmation timestamp is cleared.
create or replace function public.profile_edit(
  p_profile_id uuid,
  p_skills text[],
  p_project_interests text[],
  p_experience_summary text,
  p_preferred_roles text[],
  p_hackathon_goal text,
  p_teammate_preferences text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.participant_profiles;
begin
  if v_user_id is null then
    raise exception 'profile_edit: no authenticated user' using errcode = '42501';
  end if;

  select p.* into v_profile
  from public.participant_profiles p
  join public.hackathon_memberships m on m.id = p.membership_id
  where p.id = p_profile_id and m.user_id = v_user_id
  for update of p;

  if v_profile.id is null then
    raise exception 'profile_edit: profile not found for this user' using errcode = '42501';
  end if;
  if not public.profile_fields_valid(
    p_skills, p_project_interests, p_experience_summary,
    p_preferred_roles, p_hackathon_goal, p_teammate_preferences
  ) then
    raise exception 'profile_edit: invalid profile fields' using errcode = '22023';
  end if;

  update public.participant_profiles
  set skills = p_skills,
      project_interests = p_project_interests,
      experience_summary = p_experience_summary,
      preferred_roles = p_preferred_roles,
      hackathon_goal = p_hackathon_goal,
      teammate_preferences = p_teammate_preferences,
      status = 'draft',
      confirmed_at = null,
      edited_at = now()
  where id = p_profile_id;
end;
$$;

-- Confirms a draft profile. Only a completely blank profile is rejected:
-- every individual section may be empty, because the participant may simply
-- not have mentioned it, and nothing may be invented to fill the gap. At
-- least one section must carry real participant-provided information, so an
-- empty profile never enters the matching pool.
create or replace function public.profile_confirm(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.participant_profiles;
begin
  if v_user_id is null then
    raise exception 'profile_confirm: no authenticated user' using errcode = '42501';
  end if;

  select p.* into v_profile
  from public.participant_profiles p
  join public.hackathon_memberships m on m.id = p.membership_id
  where p.id = p_profile_id and m.user_id = v_user_id
  for update of p;

  if v_profile.id is null then
    raise exception 'profile_confirm: profile not found for this user' using errcode = '42501';
  end if;
  if v_profile.status <> 'draft' then
    raise exception 'profile_confirm: profile is already confirmed' using errcode = '22023';
  end if;
  if cardinality(v_profile.skills) = 0
     and cardinality(v_profile.project_interests) = 0
     and cardinality(v_profile.preferred_roles) = 0
     and char_length(btrim(v_profile.experience_summary)) = 0
     and char_length(btrim(v_profile.hackathon_goal)) = 0
     and char_length(btrim(v_profile.teammate_preferences)) = 0 then
    raise exception 'profile_confirm: at least one profile section must be filled in'
      using errcode = '22023';
  end if;

  update public.participant_profiles
  set status = 'confirmed', confirmed_at = now()
  where id = p_profile_id;
end;
$$;

-- Admin-only participation monitoring: interview and profile statuses with
-- timestamps, filtered by hackathon. Exposes no interview transcript and no
-- profile content. Non-admins get an empty result.
create or replace function public.participant_profile_status(p_hackathon_id uuid)
returns table (
  membership_id uuid,
  user_id uuid,
  hackathon_id uuid,
  interview_status text,
  interview_current_core_index int,
  interview_follow_ups_used int,
  interview_completed_at timestamptz,
  profile_status text,
  profile_extracted_at timestamptz,
  profile_edited_at timestamptz,
  profile_confirmed_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    return;
  end if;

  return query
    select m.id,
           m.user_id,
           m.hackathon_id,
           i.status,
           i.current_core_index,
           i.follow_ups_used,
           i.completed_at,
           p.status,
           p.extracted_at,
           p.edited_at,
           p.confirmed_at
    from public.hackathon_memberships m
    left join public.interviews i on i.membership_id = m.id
    left join public.participant_profiles p on p.membership_id = m.id
    where p_hackathon_id is null or m.hackathon_id = p_hackathon_id
    order by m.joined_at desc;
end;
$$;

-- Row Level Security -----------------------------------------------------------

alter table public.interviews enable row level security;
alter table public.interview_messages enable row level security;
alter table public.participant_profiles enable row level security;

-- interviews: progress metadata only, readable by its owner and by admins for
-- completion monitoring. All writes go through the transition functions.
create policy interviews_select_own_or_admin on public.interviews
  for select using (
    exists (
      select 1 from public.hackathon_memberships m
      where m.id = interviews.membership_id and m.user_id = auth.uid()
    )
    or public.is_admin()
  );

-- interview_messages: transcripts are readable by their owner only, never by admins.
create policy interview_messages_select_own on public.interview_messages
  for select using (
    exists (
      select 1
      from public.interviews i
      join public.hackathon_memberships m on m.id = i.membership_id
      where i.id = interview_messages.interview_id and m.user_id = auth.uid()
    )
  );

-- participant_profiles: content is readable by its owner only. Admins monitor
-- through participant_profile_status().
create policy participant_profiles_select_own on public.participant_profiles
  for select using (
    exists (
      select 1 from public.hackathon_memberships m
      where m.id = participant_profiles.membership_id and m.user_id = auth.uid()
    )
  );

-- No insert, update or delete policies on any of the three tables: the only
-- writers are the SECURITY DEFINER transition functions, which bypass RLS and
-- enforce ownership and the state machine themselves.

-- Explicit least-privilege grants ----------------------------------------------
--
-- Same approach as migration 0004: revoke the defaults (from PUBLIC too, since
-- TRUNCATE is not row-level filtered) and grant exactly what the policies
-- require. anon gets nothing: interviews are participant-only. authenticated
-- may read own rows (RLS-enforced); every write happens through the
-- execute-granted transition functions.

revoke all on public.interviews, public.interview_messages, public.participant_profiles
  from public, anon, authenticated;

grant select on public.interviews, public.interview_messages, public.participant_profiles
  to authenticated;

-- SECURITY DEFINER functions are never executable by PUBLIC or anon (Postgres
-- grants EXECUTE to PUBLIC on functions by default, so this is revoked
-- explicitly), only by authenticated sessions.
revoke execute on function
    public.interview_start(uuid, text),
    public.interview_append_answer(uuid, uuid, text),
    public.interview_append_question(uuid, int, int, text),
    public.interview_complete(uuid),
    public.profile_upsert_draft(uuid, uuid, text[], text[], text, text[], text, text),
    public.profile_edit(uuid, text[], text[], text, text[], text, text),
    public.profile_confirm(uuid),
    public.participant_profile_status(uuid)
  from public, anon;

grant execute on function
    public.interview_start(uuid, text),
    public.interview_append_answer(uuid, uuid, text),
    public.interview_append_question(uuid, int, int, text),
    public.interview_complete(uuid),
    public.profile_upsert_draft(uuid, uuid, text[], text[], text, text[], text, text),
    public.profile_edit(uuid, text[], text[], text, text[], text, text),
    public.profile_confirm(uuid),
    public.participant_profile_status(uuid)
  to authenticated;

-- Internal validator: no client role may execute it (owner only).
revoke execute on function
  public.profile_fields_valid(text[], text[], text, text[], text, text)
  from public, anon;
