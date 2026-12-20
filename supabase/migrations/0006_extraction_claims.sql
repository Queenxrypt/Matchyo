-- Matchyo migration 0006: atomic, token-guarded extraction claims.
--
-- Applies on top of migration 0005 (already applied). Adds extraction state
-- to interviews and the three SECURITY DEFINER transition functions that
-- guard AI profile extraction:
--
--   * extraction_claim()     atomically claims the right to run one extraction
--                            (row-locked, so concurrent requests cannot both
--                            reach the AI provider) and returns a unique claim
--                            token, or a status saying why not.
--   * extraction_complete()  verifies the claim token, validates and stores
--                            the extracted profile, and marks extraction
--                            completed in ONE transaction. A successful
--                            extraction — even an empty one — is never
--                            repeated.
--   * extraction_fail()      verifies the claim token and releases the claim
--                            after a handled failure, so the participant can
--                            retry once the cooldown passes.
--
-- Ownership: every function checks auth.uid() against the membership that
-- owns the interview, runs with an empty search_path, and is executable only
-- by authenticated sessions (never PUBLIC or anon). No service-role key is
-- involved anywhere.
--
-- Token ownership: a claim token is a fresh random uuid stored on the
-- interview row. Complete and fail only act when the token they present
-- matches the row's current token, so a slow or expired request can never
-- release or complete a newer request's claim.

alter table public.interviews
  add column if not exists extraction_completed_at timestamptz,
  add column if not exists extraction_claimed_at timestamptz,
  add column if not exists extraction_claim_expires_at timestamptz,
  add column if not exists extraction_claim_token uuid,
  add column if not exists extraction_attempts int not null default 0,
  add column if not exists extraction_last_attempt_at timestamptz;

alter table public.interviews
  add constraint interviews_extraction_attempts_nonnegative
    check (extraction_attempts >= 0),
  add constraint interviews_extraction_claim_pair
    check (
      (extraction_claimed_at is null) = (extraction_claim_expires_at is null)
      and (extraction_claimed_at is null) = (extraction_claim_token is null)
    );

-- Atomically claims the right to run one extraction for this interview.
-- The interview row lock serialises concurrent requests. Returns one row:
--   claim_status  'completed'   extraction already succeeded (even with an
--                               empty result), or the participant already has
--                               profile content / a confirmed profile (manual
--                               work is never overwritten by extraction)
--                 'in_progress' another request holds a live claim right now
--                 'cooldown'    the last attempt was under 30 seconds ago
--                               (enforced in the database, across instances)
--                 'claimed'     the caller owns the claim; claim_token is the
--                               token to present to extraction_complete() or
--                               extraction_fail()
--   claim_token   the claim token when claimed, otherwise null
-- A claim abandoned by a crashed request expires after 90 seconds (longer
-- than the worst-case provider call).
create or replace function public.extraction_claim(p_interview_id uuid)
returns table (claim_status text, claim_token uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_interview public.interviews;
  v_token uuid;
begin
  if v_user_id is null then
    raise exception 'extraction_claim: no authenticated user' using errcode = '42501';
  end if;

  select i.* into v_interview
  from public.interviews i
  join public.hackathon_memberships m on m.id = i.membership_id
  where i.id = p_interview_id and m.user_id = v_user_id
  for update of i;

  if v_interview.id is null then
    raise exception 'extraction_claim: interview not found for this user'
      using errcode = '42501';
  end if;
  if v_interview.status <> 'completed' then
    raise exception 'extraction_claim: interview is not completed' using errcode = '22023';
  end if;

  if v_interview.extraction_completed_at is not null then
    claim_status := 'completed';
    claim_token := null;
    return next;
    return;
  end if;

  -- Manual content (or a confirmation) is never overwritten by extraction.
  if exists (
    select 1 from public.participant_profiles p
    where p.membership_id = v_interview.membership_id
      and (
        p.status = 'confirmed'
        or cardinality(p.skills) > 0
        or cardinality(p.project_interests) > 0
        or cardinality(p.preferred_roles) > 0
        or char_length(btrim(p.experience_summary)) > 0
        or char_length(btrim(p.hackathon_goal)) > 0
        or char_length(btrim(p.teammate_preferences)) > 0
      )
  ) then
    claim_status := 'completed';
    claim_token := null;
    return next;
    return;
  end if;

  if v_interview.extraction_claimed_at is not null
     and v_interview.extraction_claim_expires_at > now() then
    claim_status := 'in_progress';
    claim_token := null;
    return next;
    return;
  end if;

  if v_interview.extraction_last_attempt_at is not null
     and v_interview.extraction_last_attempt_at > now() - interval '30 seconds' then
    claim_status := 'cooldown';
    claim_token := null;
    return next;
    return;
  end if;

  v_token := gen_random_uuid();

  update public.interviews
  set extraction_claimed_at = now(),
      extraction_claim_expires_at = now() + interval '90 seconds',
      extraction_claim_token = v_token,
      extraction_attempts = extraction_attempts + 1,
      extraction_last_attempt_at = now()
  where id = p_interview_id;

  claim_status := 'claimed';
  claim_token := v_token;
  return next;
end;
$$;

-- Completes a claimed extraction: verifies the claim token, validates and
-- stores the extracted fields as the profile draft AND marks the extraction
-- completed in one transaction. The success marker is set here, so a
-- successful extraction — even one whose result is an empty profile — can
-- never be repeated. A stale token (expired claim, or a newer claim has
-- taken over) is rejected without changing anything.
create or replace function public.extraction_complete(
  p_interview_id uuid,
  p_claim_token uuid,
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
    raise exception 'extraction_complete: no authenticated user' using errcode = '42501';
  end if;

  select i.* into v_interview
  from public.interviews i
  join public.hackathon_memberships m on m.id = i.membership_id
  where i.id = p_interview_id and m.user_id = v_user_id
  for update of i;

  if v_interview.id is null then
    raise exception 'extraction_complete: interview not found for this user'
      using errcode = '42501';
  end if;
  if v_interview.extraction_completed_at is not null then
    raise exception 'extraction_complete: extraction already completed' using errcode = '22023';
  end if;
  if v_interview.extraction_claimed_at is null
     or v_interview.extraction_claim_expires_at <= now() then
    raise exception 'extraction_complete: no active extraction claim' using errcode = '22023';
  end if;
  if p_claim_token is null or v_interview.extraction_claim_token <> p_claim_token then
    raise exception 'extraction_complete: claim token does not match' using errcode = '22023';
  end if;
  if not public.profile_fields_valid(
    p_skills, p_project_interests, p_experience_summary,
    p_preferred_roles, p_hackathon_goal, p_teammate_preferences
  ) then
    raise exception 'extraction_complete: invalid profile fields' using errcode = '22023';
  end if;

  insert into public.participant_profiles (
    membership_id, interview_id, skills, project_interests, experience_summary,
    preferred_roles, hackathon_goal, teammate_preferences, extracted_at
  ) values (
    v_interview.membership_id, p_interview_id, p_skills, p_project_interests,
    p_experience_summary, p_preferred_roles, p_hackathon_goal,
    p_teammate_preferences, now()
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
    raise exception 'extraction_complete: profile is confirmed' using errcode = '22023';
  end if;

  update public.interviews
  set extraction_completed_at = now(),
      extraction_claimed_at = null,
      extraction_claim_expires_at = null,
      extraction_claim_token = null
  where id = p_interview_id;
  return v_profile_id;
end;
$$;

-- Releases the extraction claim after a handled failure (provider error,
-- timeout, unavailable key). The token must match the row's current claim:
-- a stale request can never release a newer request's claim. Idempotent for
-- the same owner: no active claim, an expired own claim, or an already
-- completed extraction leave the row unchanged. The attempt stays counted
-- and the cooldown still runs from extraction_last_attempt_at.
create or replace function public.extraction_fail(
  p_interview_id uuid,
  p_claim_token uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_interview public.interviews;
begin
  if v_user_id is null then
    raise exception 'extraction_fail: no authenticated user' using errcode = '42501';
  end if;

  select i.* into v_interview
  from public.interviews i
  join public.hackathon_memberships m on m.id = i.membership_id
  where i.id = p_interview_id and m.user_id = v_user_id
  for update of i;

  if v_interview.id is null then
    raise exception 'extraction_fail: interview not found for this user'
      using errcode = '42501';
  end if;
  if v_interview.extraction_completed_at is not null then
    return;
  end if;
  if v_interview.extraction_claimed_at is null then
    return;
  end if;
  if p_claim_token is null or v_interview.extraction_claim_token <> p_claim_token then
    raise exception 'extraction_fail: claim token does not match' using errcode = '22023';
  end if;

  update public.interviews
  set extraction_claimed_at = null,
      extraction_claim_expires_at = null,
      extraction_claim_token = null
  where id = p_interview_id;
end;
$$;

-- Explicit least-privilege grants ----------------------------------------------
--
-- Same approach as 0004/0005: never executable by PUBLIC or anon (Postgres
-- grants EXECUTE to PUBLIC on functions by default), only by authenticated
-- sessions. participant_profile_status() is intentionally NOT redefined
-- here: PostgreSQL forbids CREATE OR REPLACE FUNCTION from changing an
-- existing function's return type, and its 0005 signature, return
-- structure and permissions stay exactly as already applied.

revoke execute on function
    public.extraction_claim(uuid),
    public.extraction_complete(uuid, uuid, text[], text[], text, text[], text, text),
    public.extraction_fail(uuid, uuid)
  from public, anon;

grant execute on function
    public.extraction_claim(uuid),
    public.extraction_complete(uuid, uuid, text[], text[], text, text[], text, text),
    public.extraction_fail(uuid, uuid)
  to authenticated;
