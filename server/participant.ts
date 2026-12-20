/**
 * Shared participant-state loaders for the interview and profile endpoints.
 * All queries run through the user-scoped client, so Row Level Security
 * decides what is visible: a participant only ever loads their own membership,
 * interview, transcript and profile.
 */

import type { Hackathon } from '../src/hackathons/types'
import type { Interview, InterviewMessage, ParticipantProfile } from '../src/interviews/types'
import type { UserClient } from './session'

type PostgrestLike = { code?: string | null }

export function isPostgrestError(error: unknown): error is PostgrestLike {
  return typeof error === 'object' && error !== null && 'code' in error
}

export type ParticipantContext =
  | {
      ok: true
      userId: string
      membershipId: string
      hackathon: Hackathon | null
    }
  | { ok: false; status: number; message: string }

/**
 * Resolves the signed-in participant's membership of the hackathon with this
 * slug. 404s carry safe messages: unknown/unavailable hackathon, or not a
 * member. The hackathon row may be null (an unpublished event is hidden by
 * RLS even from its members); callers decide whether that matters.
 */
export async function loadParticipantContext(
  client: UserClient,
  userId: string,
  slug: string,
): Promise<ParticipantContext> {
  const hackathonQuery = await client.from('hackathons').select('*').eq('slug', slug).maybeSingle()
  if (hackathonQuery.error) throw hackathonQuery.error
  const hackathon = (hackathonQuery.data as Hackathon | null) ?? null
  if (!hackathon) {
    return { ok: false, status: 404, message: 'This hackathon isn’t available right now.' }
  }

  const membershipQuery = await client
    .from('hackathon_memberships')
    .select('id, user_id, hackathon_id, joined_at')
    .eq('user_id', userId)
  if (membershipQuery.error) throw membershipQuery.error
  const membership = (membershipQuery.data as Array<{ id: string; hackathon_id: string }> | null)?.find(
    (row) => row.hackathon_id === hackathon.id,
  )
  if (!membership) {
    return {
      ok: false,
      status: 404,
      message: 'Join this hackathon on Matchyo before starting your interview.',
    }
  }

  return { ok: true, userId, membershipId: membership.id, hackathon }
}

export type InterviewState = {
  interview: Interview | null
  messages: InterviewMessage[]
}

/** The participant's interview for one membership, with its transcript in order. */
export async function loadInterviewState(
  client: UserClient,
  membershipId: string,
): Promise<InterviewState> {
  const interviewQuery = await client
    .from('interviews')
    .select('*')
    .eq('membership_id', membershipId)
    .maybeSingle()
  if (interviewQuery.error) throw interviewQuery.error
  const interview = (interviewQuery.data as Interview | null) ?? null
  if (!interview) return { interview: null, messages: [] }
  return { interview, messages: await loadMessages(client, interview.id) }
}

export async function loadMessages(
  client: UserClient,
  interviewId: string,
): Promise<InterviewMessage[]> {
  const messagesQuery = await client
    .from('interview_messages')
    .select('*')
    .eq('interview_id', interviewId)
    .order('sequence_number', { ascending: true })
  if (messagesQuery.error) throw messagesQuery.error
  return (messagesQuery.data as InterviewMessage[] | null) ?? []
}

/** The participant's profile for one membership, or null before extraction. */
export async function loadProfile(
  client: UserClient,
  membershipId: string,
): Promise<ParticipantProfile | null> {
  const profileQuery = await client
    .from('participant_profiles')
    .select('*')
    .eq('membership_id', membershipId)
    .maybeSingle()
  if (profileQuery.error) throw profileQuery.error
  return (profileQuery.data as ParticipantProfile | null) ?? null
}
