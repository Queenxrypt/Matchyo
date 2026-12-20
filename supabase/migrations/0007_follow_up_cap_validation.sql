-- Matchyo migration 0007: explicit follow-up cap validation.
--
-- Applies on top of migrations 0001-0006 (all applied). ADDITIVE: it only
-- redefines public.interview_append_question with the exact same signature
-- and return type as migration 0005 (CREATE OR REPLACE cannot change a
-- return type, and does not here), so it is safe to run on the current
-- database. Its privileges are preserved automatically by CREATE OR REPLACE.
--
-- What changes: the follow-up branch now explicitly rejects a third
-- follow-up (p_follow_up_index > 2) with the intended validation error
-- (22023) BEFORE the update runs. Previously the request still failed —
-- the interviews table check constraint follow_ups_used between 0 and 2
-- refused it — but with constraint error 23514 and only after the update
-- statement started. The cap itself was never bypassable; this migration
-- makes the function's own guard match its documented intent.
--
-- Everything else in the function is byte-for-byte the 0005 definition.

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
    -- Follow-up to the current core question. Explicitly capped at two
    -- (matching the table constraint) so the intended validation error is
    -- returned before any update is attempted.
    if p_core_index <> v_interview.current_core_index
       or p_follow_up_index <> v_interview.follow_ups_used + 1
       or p_follow_up_index > 2 then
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

-- No grant changes: CREATE OR REPLACE preserves the existing ownership and
-- the authenticated-only EXECUTE privilege granted in migration 0005.
