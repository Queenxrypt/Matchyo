/**
 * POST /api/profile/edit
 *
 * Applies participant edits to their profile through profile_edit(). Works on
 * a draft or a confirmed profile: a confirmed profile returns to draft
 * (excluded from matching eligibility until reconfirmed). Fields are
 * validated here and again by the database.
 */

import {
  hasProfileErrors,
  normalizeProfileFields,
  validateProfileFields,
} from '../../src/interviews/logic.js'
import type { ProfileFields } from '../../src/interviews/types.js'
import { editProfile, type RpcResult } from '../../src/interviews/rpc.js'
import { errorResponse, jsonResponse, readJsonBody, requireSlug, rpcFailure } from '../../server/http.js'
import { loadParticipantContext, loadProfile } from '../../server/participant.js'
import { errorName, logEvent } from '../../server/log.js'
import { allowRequest } from '../../server/rateLimit.js'
import { userClientFromRequest, type UserClient } from '../../server/session.js'

/** Reads the six profile fields from a parsed body; null when any is missing or wrongly typed. */
function readFields(value: Record<string, unknown>): ProfileFields | null {
  const fields = value.fields
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) return null
  const record = fields as Record<string, unknown>
  const list = (key: string): string[] | null => {
    const items = record[key]
    return Array.isArray(items) && items.every((item): item is string => typeof item === 'string')
      ? items
      : null
  }
  const text = (key: string): string | null => (typeof record[key] === 'string' ? (record[key] as string) : null)
  const skills = list('skills')
  const projectInterests = list('project_interests')
  const experienceSummary = text('experience_summary')
  const preferredRoles = list('preferred_roles')
  const hackathonGoal = text('hackathon_goal')
  const teammatePreferences = text('teammate_preferences')
  if (
    skills === null ||
    projectInterests === null ||
    experienceSummary === null ||
    preferredRoles === null ||
    hackathonGoal === null ||
    teammatePreferences === null
  ) {
    return null
  }
  return {
    skills,
    project_interests: projectInterests,
    experience_summary: experienceSummary,
    preferred_roles: preferredRoles,
    hackathon_goal: hackathonGoal,
    teammate_preferences: teammatePreferences,
  }
}

export async function handleProfileEdit(
  client: UserClient,
  userId: string,
  body: { slug: string; fields: ProfileFields },
): Promise<Response> {
  if (!allowRequest(`profile:${userId}`)) {
    return errorResponse(429, 'You’re doing that too quickly. Wait a moment and try again.')
  }

  const context = await loadParticipantContext(client, userId, body.slug)
  if (!context.ok) return errorResponse(context.status, context.message)

  const fieldErrors = validateProfileFields(body.fields)
  if (hasProfileErrors(fieldErrors)) {
    return errorResponse(400, 'Check the highlighted fields and try again.', { fieldErrors })
  }

  const profile = await loadProfile(client, context.membershipId)
  if (!profile) return errorResponse(404, 'Complete your interview first, then review your profile.')

  const edited: RpcResult<null> = await editProfile(client, profile.id, normalizeProfileFields(body.fields))
  if (!edited.ok) {
    const mapped = rpcFailure(edited)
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

    const fields = readFields(body.value)
    if (!fields) return errorResponse(400, 'That request wasn’t understood. Try again.')

    return await handleProfileEdit(session.client, session.userId, { slug, fields })
  } catch (error) {
    // Log the error class only: never request bodies, tokens, keys or messages.
    logEvent('endpoint_exception', { endpoint: 'profile/edit', errorName: errorName(error) })
    return errorResponse(500, 'Something went wrong. Please try again.')
  }
}
