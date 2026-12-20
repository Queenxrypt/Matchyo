-- Matchyo migration 0008: teammate matching candidates (Stage 5).
--
-- Applies on top of migrations 0001-0007. ADDITIVE ONLY: one new read-only
-- function; no table, column, policy or existing function is changed.
--
-- Why a function: participant_profiles is readable by its owner only (0005
-- RLS), and that stays true. Matching needs a participant to see OTHER
-- participants' confirmed matching profiles, so the read goes through this
-- SECURITY DEFINER function, which is the single, narrow path for it and
-- enforces every eligibility rule itself:
--
--   * the caller must be signed in;
--   * the hackathon must be published;
--   * the caller must be a member of that hackathon;
--   * the caller's own profile for that hackathon must be confirmed (matching
--     only opens after the participant has reviewed and confirmed theirs);
--   * only OTHER members of the SAME hackathon are returned (never the caller,
--     never anyone from another hackathon);
--   * only CONFIRMED profiles are returned (drafts are never visible);
--   * only matching fields are returned: the profile id, the optional public
--     display name, and the six confirmed profile fields. Never user ids,
--     emails, membership ids, interview transcripts or any auth data.
--
-- Errors (mapped to safe messages by the server endpoint):
--   42501  not signed in, hackathon unavailable, or not a member
--   22023  the caller's own profile is not confirmed yet
--
-- Scoring is NOT done here: it is deterministic application logic on the
-- server (server/matching/scoring.ts), kept out of SQL and out of any LLM.

create or replace function public.matching_candidates(p_hackathon_id uuid)
returns table (
  profile_id uuid,
  display_name text,
  skills text[],
  project_interests text[],
  experience_summary text,
  preferred_roles text[],
  hackathon_goal text,
  teammate_preferences text,
  confirmed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_membership_id uuid;
begin
  if v_user_id is null then
    raise exception 'matching_candidates: no authenticated user' using errcode = '42501';
  end if;

  if p_hackathon_id is null or not exists (
    select 1 from public.hackathons h
    where h.id = p_hackathon_id and h.status = 'published'
  ) then
    raise exception 'matching_candidates: hackathon not available' using errcode = '42501';
  end if;

  select m.id into v_membership_id
  from public.hackathon_memberships m
  where m.hackathon_id = p_hackathon_id and m.user_id = v_user_id;

  if v_membership_id is null then
    raise exception 'matching_candidates: not a member of this hackathon' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.participant_profiles p
    where p.membership_id = v_membership_id and p.status = 'confirmed'
  ) then
    raise exception 'matching_candidates: confirm your profile first' using errcode = '22023';
  end if;

  return query
    select p.id,
           pr.display_name,
           p.skills,
           p.project_interests,
           p.experience_summary,
           p.preferred_roles,
           p.hackathon_goal,
           p.teammate_preferences,
           p.confirmed_at
    from public.participant_profiles p
    join public.hackathon_memberships m on m.id = p.membership_id
    left join public.profiles pr on pr.id = m.user_id
    where m.hackathon_id = p_hackathon_id
      and m.user_id <> v_user_id
      and p.status = 'confirmed'
    order by p.id
    -- Hard upper bound on one response; far above any single event's size
    -- for the MVP, and keeps the function's cost bounded.
    limit 1000;
end;
$$;

comment on function public.matching_candidates(uuid) is
  'Stage 5: other confirmed participants of the same published hackathon, for a member whose own profile is confirmed. Matching fields only.';

-- Least privilege: never executable by PUBLIC or anon (Postgres grants EXECUTE
-- to PUBLIC by default), only by signed-in sessions.
revoke execute on function public.matching_candidates(uuid) from public, anon;
grant execute on function public.matching_candidates(uuid) to authenticated;
