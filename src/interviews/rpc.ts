import type { MatchyoSupabaseClient } from '../lib/supabase'
import type { ParticipantProfileStatus, ProfileDraftInput, ProfileEditInput } from './types'

/**
 * Typed calls to the migration 0005 SECURITY DEFINER transition functions.
 *
 * Every write to the Stage 4 tables goes through these database functions,
 * which enforce ownership (auth.uid()) and the interview state machine
 * themselves. The Vercel server functions call this layer with a client built
 * from the participant's own JWT, so the same RLS and ownership rules apply
 * server-side. This module is plain plumbing and holds no secrets: the Postgres
 * functions are the security boundary, so sharing it between environments is
 * safe by construction.
 */

export type RpcResult<T> =
  | { ok: true; data: T }
  /** Failed rpc call; `code` is the PostgreSQL error code (e.g. '42501', '22023') when present. */
  | { ok: false; code: string | null }

/** Ownership failure: the row doesn't exist or doesn't belong to this session's user. */
export const RPC_FORBIDDEN = '42501'

/** Validation or state-machine conflict: duplicate submit, out-of-sequence turn, invalid fields. */
export const RPC_CONFLICT = '22023'

/** Creates the interview and its first core question atomically; idempotent. Returns the interview id. */
export async function startInterview(
  client: MatchyoSupabaseClient,
  membershipId: string,
  firstQuestion: string,
): Promise<RpcResult<string>> {
  const { data, error } = await client.rpc('interview_start', {
    p_membership_id: membershipId,
    p_first_question: firstQuestion,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: data as string }
}

/** Records one answer to the interview's pending question. Fails cleanly on replays and duplicates. */
export async function appendAnswer(
  client: MatchyoSupabaseClient,
  interviewId: string,
  questionMessageId: string,
  content: string,
): Promise<RpcResult<null>> {
  const { error } = await client.rpc('interview_append_answer', {
    p_interview_id: interviewId,
    p_question_message_id: questionMessageId,
    p_content: content,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: null }
}

/** Appends the next question (core or follow-up) and advances progress, sequence-validated in the database. */
export async function appendQuestion(
  client: MatchyoSupabaseClient,
  interviewId: string,
  coreIndex: number,
  followUpIndex: number,
  content: string,
): Promise<RpcResult<null>> {
  const { error } = await client.rpc('interview_append_question', {
    p_interview_id: interviewId,
    p_core_index: coreIndex,
    p_follow_up_index: followUpIndex,
    p_content: content,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: null }
}

/** Marks the interview completed once all six core questions are answered; idempotent. */
export async function completeInterview(
  client: MatchyoSupabaseClient,
  interviewId: string,
): Promise<RpcResult<null>> {
  const { error } = await client.rpc('interview_complete', {
    p_interview_id: interviewId,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: null }
}

/** Stores or refreshes a profile draft (manual-entry fallback only; never touches extraction state). Returns the profile id. */
export async function upsertProfileDraft(
  client: MatchyoSupabaseClient,
  draft: ProfileDraftInput,
): Promise<RpcResult<string>> {
  const { data, error } = await client.rpc('profile_upsert_draft', {
    p_membership_id: draft.membership_id,
    p_interview_id: draft.interview_id,
    p_skills: draft.skills,
    p_project_interests: draft.project_interests,
    p_experience_summary: draft.experience_summary,
    p_preferred_roles: draft.preferred_roles,
    p_hackathon_goal: draft.hackathon_goal,
    p_teammate_preferences: draft.teammate_preferences,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: data as string }
}

/** Outcome of the atomic database extraction claim (migration 0006). */
export type ExtractionClaimStatus = 'claimed' | 'completed' | 'in_progress' | 'cooldown'

/** The claim's status and, when claimed, the token that owns it. */
export type ExtractionClaimOutcome = {
  status: ExtractionClaimStatus
  token: string | null
}

/**
 * Atomically claims the right to run one extraction (row-locked; serialises
 * concurrent requests). On success returns the status and the claim token
 * that must be presented to extraction_complete() / extraction_fail().
 */
export async function claimExtraction(
  client: MatchyoSupabaseClient,
  interviewId: string,
): Promise<RpcResult<ExtractionClaimOutcome>> {
  const { data, error } = await client.rpc('extraction_claim', { p_interview_id: interviewId })
  if (error) return { ok: false, code: error.code ?? null }
  // returns-table functions come back as an array of rows.
  const rows = (Array.isArray(data) ? data : data === null ? [] : [data]) as Array<{
    claim_status?: unknown
    claim_token?: unknown
  }>
  const row = rows[0]
  const status = row?.claim_status
  if (
    status !== 'claimed' &&
    status !== 'completed' &&
    status !== 'in_progress' &&
    status !== 'cooldown'
  ) {
    return { ok: false, code: null }
  }
  const token = typeof row?.claim_token === 'string' ? row.claim_token : null
  if (status === 'claimed' && !token) return { ok: false, code: null }
  return { ok: true, data: { status, token } }
}

/**
 * Stores the extracted fields as the profile draft AND marks extraction
 * completed, in one transaction, after verifying the claim token. Returns
 * the profile id.
 */
export async function completeExtraction(
  client: MatchyoSupabaseClient,
  interviewId: string,
  claimToken: string,
  fields: ProfileEditInput,
): Promise<RpcResult<string>> {
  const { data, error } = await client.rpc('extraction_complete', {
    p_interview_id: interviewId,
    p_claim_token: claimToken,
    p_skills: fields.skills,
    p_project_interests: fields.project_interests,
    p_experience_summary: fields.experience_summary,
    p_preferred_roles: fields.preferred_roles,
    p_hackathon_goal: fields.hackathon_goal,
    p_teammate_preferences: fields.teammate_preferences,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: data as string }
}

/**
 * Releases the extraction claim after a handled failure, after verifying the
 * claim token (a stale request can never release a newer claim). Retry is
 * possible once the cooldown passes.
 */
export async function failExtraction(
  client: MatchyoSupabaseClient,
  interviewId: string,
  claimToken: string,
): Promise<RpcResult<null>> {
  const { error } = await client.rpc('extraction_fail', {
    p_interview_id: interviewId,
    p_claim_token: claimToken,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: null }
}

/** Applies participant edits; a confirmed profile returns to draft until reconfirmed. */
export async function editProfile(
  client: MatchyoSupabaseClient,
  profileId: string,
  fields: ProfileEditInput,
): Promise<RpcResult<null>> {
  const { error } = await client.rpc('profile_edit', {
    p_profile_id: profileId,
    p_skills: fields.skills,
    p_project_interests: fields.project_interests,
    p_experience_summary: fields.experience_summary,
    p_preferred_roles: fields.preferred_roles,
    p_hackathon_goal: fields.hackathon_goal,
    p_teammate_preferences: fields.teammate_preferences,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: null }
}

/** Confirms a draft profile once every section is filled in. */
export async function confirmProfile(
  client: MatchyoSupabaseClient,
  profileId: string,
): Promise<RpcResult<null>> {
  const { error } = await client.rpc('profile_confirm', {
    p_profile_id: profileId,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: null }
}

/** Admin-only monitoring statuses, optionally filtered to one hackathon. Empty for non-admins. */
export async function participantProfileStatus(
  client: MatchyoSupabaseClient,
  hackathonId: string | null = null,
): Promise<RpcResult<ParticipantProfileStatus[]>> {
  const { data, error } = await client.rpc('participant_profile_status', {
    p_hackathon_id: hackathonId,
  })
  if (error) return { ok: false, code: error.code ?? null }
  return { ok: true, data: (data ?? []) as ParticipantProfileStatus[] }
}
