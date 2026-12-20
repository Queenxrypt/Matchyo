import { getSupabase } from '../lib/supabase'
import { getHackathonBySlug } from '../hackathons/api'
import type { Hackathon } from '../hackathons/types'
import type { Interview, InterviewMessage, ParticipantProfile, ProfileFields } from './types'
import type { ExtractResponse, MyInterviewState, TurnResponse } from './types'

/**
 * Browser-side interview API.
 *
 * Writes and AI decisions go exclusively through the four server endpoints
 * (never Fireworks directly from the browser); reads of the participant's
 * own rows go straight through Supabase under Row Level Security, which
 * already limits them to their own membership, interview, transcript and
 * profile. All writes ultimately run through the database transition
 * functions on the server.
 */

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string }

const NOT_SIGNED_IN = 'Your session has expired. Sign in and try again.'
const UNREACHABLE = 'Couldn’t reach the server. Check your connection and try again.'
const UNEXPECTED = 'Something went wrong. Please try again.'

async function accessToken(): Promise<string | null> {
  const { data } = await getSupabase().auth.getSession()
  return data.session?.access_token ?? null
}

/** POSTs to a Matchyo server endpoint with the session token. Shared with the matching API. */
export async function callApi<T>(
  path: 'interview/turn' | 'interview/extract' | 'profile/edit' | 'profile/confirm' | 'matching/list',
  body: Record<string, unknown>,
): Promise<ApiResult<T>> {
  // Never throws: every failure path (missing session, network error,
  // unreadable response) returns a result so callers can always show it.
  try {
    const token = await accessToken()
    if (!token) return { ok: false, status: 401, message: NOT_SIGNED_IN }

    const response = await fetch(`/api/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: unknown } | null
      const message = payload && typeof payload.message === 'string' && payload.message.trim()
        ? payload.message
        : UNEXPECTED
      return { ok: false, status: response.status, message }
    }
    return { ok: true, data: (await response.json()) as T }
  } catch {
    return { ok: false, status: 0, message: UNREACHABLE }
  }
}

/** Starts, resumes or advances an interview turn. Send the answer to the pending question, or nothing to (re)fetch state. */
export function interviewTurn(
  slug: string,
  questionMessageId: string | null,
  answerText: string | null,
): Promise<ApiResult<TurnResponse>> {
  return callApi<TurnResponse>('interview/turn', { slug, questionMessageId, answerText })
}

/** Runs AI extraction for a completed interview and returns the stored profile draft. */
export function extractProfile(slug: string): Promise<ApiResult<ExtractResponse>> {
  return callApi<ExtractResponse>('interview/extract', { slug })
}

/** Response body of POST /api/profile/edit and /api/profile/confirm. */
type ProfileEnvelope = { profile: ParticipantProfile }

const MALFORMED_RESPONSE = 'Something went wrong. Please try again.'

/** Unwraps the `{ profile }` envelope the profile endpoints return. */
function unwrapProfile(result: ApiResult<ProfileEnvelope>): ApiResult<ParticipantProfile> {
  if (!result.ok) return result
  const profile = result.data?.profile
  if (!profile || typeof profile !== 'object') {
    return { ok: false, status: 500, message: MALFORMED_RESPONSE }
  }
  return { ok: true, data: profile }
}

/** Saves participant edits (a confirmed profile returns to draft). */
export async function saveProfileEdit(
  slug: string,
  fields: ProfileFields,
): Promise<ApiResult<ParticipantProfile>> {
  return unwrapProfile(await callApi<ProfileEnvelope>('profile/edit', { slug, fields }))
}

/** Confirms a draft profile. */
export async function confirmMyProfile(slug: string): Promise<ApiResult<ParticipantProfile>> {
  return unwrapProfile(await callApi<ProfileEnvelope>('profile/confirm', { slug }))
}

type OwnRow = { id: string; hackathon_id: string }

/**
 * Loads the participant's own interview state for one hackathon slug via RLS
 * reads (no AI, no writes). 404-style results carry safe messages.
 */
export async function loadMyInterviewState(slug: string): Promise<
  { ok: true; state: MyInterviewState } | { ok: false; status: 404; message: string }
> {
  const client = getSupabase()

  const hackathon: Hackathon | null = await getHackathonBySlug(slug)
  if (!hackathon) {
    return { ok: false, status: 404, message: 'This hackathon isn’t available right now.' }
  }

  const session = await client.auth.getSession()
  const userId = session.data.session?.user?.id
  if (!userId) {
    return { ok: false, status: 404, message: 'Join this hackathon on Matchyo to build your profile.' }
  }

  const membershipQuery = await client
    .from('hackathon_memberships')
    .select('id, user_id, hackathon_id, joined_at')
    .eq('user_id', userId)
  if (membershipQuery.error) throw membershipQuery.error
  const membership = (membershipQuery.data as OwnRow[] | null)?.find(
    (row) => row.hackathon_id === hackathon.id,
  )
  if (!membership) {
    return { ok: false, status: 404, message: 'Join this hackathon on Matchyo to build your profile.' }
  }

  const interviewQuery = await client
    .from('interviews')
    .select('*')
    .eq('membership_id', membership.id)
    .maybeSingle()
  if (interviewQuery.error) throw interviewQuery.error
  const interview = (interviewQuery.data as Interview | null) ?? null

  let messages: InterviewMessage[] = []
  if (interview) {
    const messagesQuery = await client
      .from('interview_messages')
      .select('*')
      .eq('interview_id', interview.id)
      .order('sequence_number', { ascending: true })
    if (messagesQuery.error) throw messagesQuery.error
    messages = (messagesQuery.data as InterviewMessage[] | null) ?? []
  }

  const profileQuery = await client
    .from('participant_profiles')
    .select('*')
    .eq('membership_id', membership.id)
    .maybeSingle()
  if (profileQuery.error) throw profileQuery.error
  const profile = (profileQuery.data as ParticipantProfile | null) ?? null

  return {
    ok: true,
    state: { hackathon, membershipId: membership.id, interview, messages, profile },
  }
}

/** Reads just the interview and profile for an already-known membership id (RLS: own rows only). */
export async function loadMyInterviewByMembership(
  membershipId: string,
): Promise<{ interview: Interview | null; profile: ParticipantProfile | null }> {
  const client = getSupabase()

  const interviewQuery = await client
    .from('interviews')
    .select('*')
    .eq('membership_id', membershipId)
    .maybeSingle()
  if (interviewQuery.error) throw interviewQuery.error
  const interview = (interviewQuery.data as Interview | null) ?? null

  const profileQuery = await client
    .from('participant_profiles')
    .select('*')
    .eq('membership_id', membershipId)
    .maybeSingle()
  if (profileQuery.error) throw profileQuery.error
  const profile = (profileQuery.data as ParticipantProfile | null) ?? null

  return { interview, profile }
}
