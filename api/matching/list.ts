/**
 * POST /api/matching/list
 *
 * Teammate recommendations for one hackathon the participant has joined.
 * Body: { slug }.
 *
 * Eligibility is enforced by the database: matching_candidates() (migration
 * 0008) returns only other members of the same published hackathon with
 * confirmed profiles, and only when the caller is a member whose own profile
 * is confirmed. This endpoint checks the same conditions first to give clear
 * states, then scores the candidates with the deterministic scoring module.
 * No AI is called here. No transcript, account or contact data is returned.
 *
 * Responses (200):
 *   { state: 'ready', hackathon, matches[] }            matches may be empty
 *   { state: 'profile_required', hackathon, profileStatus }
 *
 * Each match carries only the overall score, match category, reasons and
 * relevant skills. The per-category scoring breakdown is internal and is
 * stripped (toPublicMatch) before responding, so participants cannot retrieve
 * individual scoring dimensions from this endpoint.
 * Errors: 401 session, 400 bad body, 404 hackathon unavailable / not a
 * member, 429 rate limit, 500 unexpected.
 */

import type { MatchesResponse, MatchingFields } from '../../src/matching/types.js'
import type { ParticipantProfile } from '../../src/interviews/types.js'
import { RPC_CONFLICT, RPC_FORBIDDEN } from '../../src/interviews/rpc.js'
import { errorResponse, jsonResponse, readJsonBody, requireSlug } from '../../server/http.js'
import { errorName, logEvent } from '../../server/log.js'
import { loadCandidates } from '../../server/matching/candidates.js'
import { rankMatches, toPublicMatch } from '../../server/matching/scoring.js'
import { loadParticipantContext, loadProfile } from '../../server/participant.js'
import { allowRequest } from '../../server/rateLimit.js'
import { userClientFromRequest, type UserClient } from '../../server/session.js'

const UNAVAILABLE = 'Matching isn’t available for this hackathon.'

function fieldsOf(profile: ParticipantProfile): MatchingFields {
  return {
    skills: profile.skills,
    projectInterests: profile.project_interests,
    experienceSummary: profile.experience_summary,
    preferredRoles: profile.preferred_roles,
    hackathonGoal: profile.hackathon_goal,
    teammatePreferences: profile.teammate_preferences,
  }
}

export async function handleMatches(
  client: UserClient,
  userId: string,
  body: { slug: string },
): Promise<Response> {
  if (!allowRequest(`matching:${userId}`)) {
    return errorResponse(429, 'You’re doing that too quickly. Wait a moment and try again.')
  }

  // Membership of THIS hackathon, resolved under RLS (own rows only).
  const context = await loadParticipantContext(client, userId, body.slug)
  if (!context.ok) return errorResponse(context.status, context.message)
  const hackathon = context.hackathon
  if (!hackathon || hackathon.status !== 'published') return errorResponse(404, UNAVAILABLE)
  const event = { slug: hackathon.slug, name: hackathon.name }

  // The participant's own profile for this membership (RLS: own row only).
  const profile = await loadProfile(client, context.membershipId)
  if (!profile || profile.status !== 'confirmed') {
    const response: MatchesResponse = {
      state: 'profile_required',
      hackathon: event,
      profileStatus: profile ? 'draft' : 'missing',
    }
    return jsonResponse(200, response)
  }

  const loaded = await loadCandidates(client, hackathon.id)
  if (!loaded.ok) {
    if (loaded.code === RPC_CONFLICT) {
      // The database saw an unconfirmed profile (e.g. edited a moment ago).
      const response: MatchesResponse = { state: 'profile_required', hackathon: event, profileStatus: 'draft' }
      return jsonResponse(200, response)
    }
    if (loaded.code === RPC_FORBIDDEN) return errorResponse(404, UNAVAILABLE)
    logEvent('matching_candidates_failed', { endpoint: 'matching/list', rpcCode: loaded.code ?? 'none' })
    return errorResponse(500, 'Something went wrong. Please try again.')
  }

  const response: MatchesResponse = {
    state: 'ready',
    hackathon: event,
    matches: rankMatches(fieldsOf(profile), profile.id, loaded.candidates).map(toPublicMatch),
  }
  return jsonResponse(200, response)
}

export async function POST(request: Request): Promise<Response> {
  try {
    // Verifies the token with Supabase Auth; userId is the verified identity.
    const session = await userClientFromRequest(request)
    if (!session.ok) return errorResponse(session.status, session.message)

    const body = await readJsonBody(request)
    if (!body.ok) return errorResponse(body.status, body.message)

    const slug = requireSlug(body.value.slug)
    if (!slug) return errorResponse(400, 'That request wasn’t understood. Try again.')

    return await handleMatches(session.client, session.userId, { slug })
  } catch (error) {
    // Log the error class only: never request bodies, tokens, keys or profile data.
    logEvent('endpoint_exception', { endpoint: 'matching/list', errorName: errorName(error) })
    return errorResponse(500, 'Something went wrong. Please try again.')
  }
}
