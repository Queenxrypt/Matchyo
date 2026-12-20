/**
 * POST /api/profile/confirm
 *
 * Confirms a draft profile through profile_confirm(). Only a completely
 * blank profile is rejected: any single filled section is enough, and every
 * other section may stay empty — nothing is fabricated to satisfy
 * confirmation. The same rule is enforced again by the database.
 */

import { isProfileBlank, profileFieldsOf } from '../../src/interviews/logic.js'
import { confirmProfile, type RpcResult } from '../../src/interviews/rpc.js'
import { errorResponse, jsonResponse, readJsonBody, requireSlug, rpcFailure } from '../../server/http.js'
import { loadParticipantContext, loadProfile } from '../../server/participant.js'
import { errorName, logEvent } from '../../server/log.js'
import { allowRequest } from '../../server/rateLimit.js'
import { userClientFromRequest, type UserClient } from '../../server/session.js'

export async function handleProfileConfirm(
  client: UserClient,
  userId: string,
  body: { slug: string },
): Promise<Response> {
  if (!allowRequest(`profile:${userId}`)) {
    return errorResponse(429, 'You’re doing that too quickly. Wait a moment and try again.')
  }

  const context = await loadParticipantContext(client, userId, body.slug)
  if (!context.ok) return errorResponse(context.status, context.message)

  const profile = await loadProfile(client, context.membershipId)
  if (!profile) return errorResponse(404, 'Complete your interview first, then review your profile.')

  if (profile.status === 'confirmed') {
    return errorResponse(409, 'Your profile is already confirmed. Edit it if something changed.')
  }
  if (isProfileBlank(profileFieldsOf(profile))) {
    return errorResponse(400, 'Add at least one detail before confirming your profile.')
  }

  const confirmed: RpcResult<null> = await confirmProfile(client, profile.id)
  if (!confirmed.ok) {
    const mapped = rpcFailure(confirmed)
    return errorResponse(mapped?.status ?? 500, mapped?.message ?? 'Something went wrong. Please try again.')
  }

  const refreshed = await loadProfile(client, context.membershipId)
  if (!refreshed) return errorResponse(500, 'Something went wrong. Please try again.')
  return jsonResponse(200, { profile: refreshed })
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

    return await handleProfileConfirm(session.client, session.userId, { slug })
  } catch (error) {
    // Log the error class only: never request bodies, tokens, keys or messages.
    logEvent('endpoint_exception', { endpoint: 'profile/confirm', errorName: errorName(error) })
    return errorResponse(500, 'Something went wrong. Please try again.')
  }
}
