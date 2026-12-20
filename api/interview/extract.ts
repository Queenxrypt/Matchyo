/**
 * POST /api/interview/extract
 *
 * Extracts the structured profile draft from a completed interview using
 * Fireworks, validates it, and stores it.
 *
 * Spending and concurrency protection is enforced by the database, not by
 * this process (so it holds across every Vercel instance):
 *   1. extraction_claim() atomically takes a row-locked claim on the interview.
 *      Only one extraction per membership can be in flight; a concurrent
 *      request gets 'in_progress' (429) and never reaches Fireworks.
 *   2. A 30 second cooldown between attempts (tracked in the database) stops
 *      rapid retries; a claim abandoned by a crashed request expires after 90 s.
 *   3. On success, extraction_complete() stores the profile and marks the
 *      extraction completed in one transaction — so a successful extraction,
 *      even one that produced an empty profile, is never repeated (409).
 *   4. On failure (provider error, timeout, unavailable key) extraction_fail()
 *      releases the claim so the participant can retry after the cooldown.
 *      A blank manual-entry draft is stored so the journey is never blocked;
 *      it is flagged (extractionFailed / aiAvailable) and never presented as
 *      an AI-generated profile, and manual content is never overwritten.
 */

import { EMPTY_PROFILE_FIELDS, isProfileBlank, profileFieldsOf } from '../../src/interviews/logic.js'
import {
  claimExtraction,
  completeExtraction,
  failExtraction,
  upsertProfileDraft,
} from '../../src/interviews/rpc.js'
import type { ParticipantProfile } from '../../src/interviews/types.js'
import { describeLlmError, fireworksClientFromEnv, type LlmClient } from '../../server/fireworks.js'
import { errorResponse, jsonResponse, readJsonBody, requireSlug, rpcFailure } from '../../server/http.js'
import { errorName, logEvent } from '../../server/log.js'
import { loadInterviewState, loadParticipantContext, loadProfile } from '../../server/participant.js'
import { extractionSystemPrompt, transcriptText } from '../../server/prompts.js'
import { allowRequest } from '../../server/rateLimit.js'
import { PROFILE_EXTRACTION_SCHEMA, validateExtractedProfile } from '../../server/schemas.js'
import { userClientFromRequest, type UserClient } from '../../server/session.js'

export type ExtractResponse = {
  profile: ParticipantProfile
  /** True when the stored draft is empty because extraction failed or AI was unavailable: manual entry is needed. */
  extractionFailed: boolean
  /** False when no Fireworks key is configured: AI extraction (and follow-ups) are unavailable. */
  aiAvailable: boolean
}

export async function handleExtract(
  client: UserClient,
  userId: string,
  llm: LlmClient | null,
  body: { slug: string },
): Promise<Response> {
  if (!allowRequest(`extract:${userId}`)) {
    return errorResponse(429, 'You’re doing that too quickly. Wait a moment and try again.')
  }

  const context = await loadParticipantContext(client, userId, body.slug)
  if (!context.ok) return errorResponse(context.status, context.message)

  const state = await loadInterviewState(client, context.membershipId)
  if (!state.interview || state.interview.status !== 'completed') {
    return errorResponse(409, 'Complete the interview first, then your profile will be generated.')
  }

  // Atomic, row-locked database claim: at most one request can pass this point
  // per membership at a time. Everything before the AI call is decided here.
  const claim = await claimExtraction(client, state.interview.id)
  if (!claim.ok) {
    const mapped = rpcFailure(claim)
    return errorResponse(mapped?.status ?? 500, mapped?.message ?? 'Something went wrong. Please try again.')
  }
  if (claim.data.status === 'completed') {
    return errorResponse(409, 'Your profile already exists. Review and edit it instead.')
  }
  if (claim.data.status === 'in_progress') {
    return errorResponse(429, 'Your profile is already being generated. Wait a moment and try again.')
  }
  if (claim.data.status === 'cooldown') {
    return errorResponse(429, 'Profile generation was just attempted. Wait a moment and try again.')
  }
  // claim.data.status === 'claimed' and the token owns the claim.
  const claimToken = claim.data.token!

  const aiAvailable = llm !== null
  let fields = { ...EMPTY_PROFILE_FIELDS }
  let extractionFailed = true
  if (llm) {
    const extraction = await llm.completeJson(
      {
        system: extractionSystemPrompt(context.hackathon),
        messages: [{ role: 'user', content: transcriptText(state.messages) }],
        jsonSchema: PROFILE_EXTRACTION_SCHEMA,
        maxTokens: 1500,
      },
      validateExtractedProfile,
    )
    if (extraction.ok) {
      fields = extraction.value
      extractionFailed = false
    } else {
      // Content-free diagnostics only (kind, status, codes, counts, model).
      logEvent('fireworks_extraction_failed', {
        endpoint: 'interview/extract',
        ...describeLlmError(extraction.error),
      })
    }
  }

  if (!extractionFailed) {
    // Stores the draft and marks extraction completed in one transaction,
    // verified by the claim token so a stale request can never complete a
    // newer request's extraction.
    const completed = await completeExtraction(client, state.interview.id, claimToken, fields)
    if (!completed.ok) {
      // The PostgreSQL error code is a fixed identifier, safe to log.
      logEvent('extraction_complete_failed', {
        endpoint: 'interview/extract',
        rpcCode: completed.code ?? 'none',
      })
      // The claim may have expired mid-call, the profile changed underneath,
      // or a newer claim took over. Release is token-guarded too, so this
      // can only clear our own claim; a token mismatch is safely ignored.
      await failExtraction(client, state.interview.id, claimToken)
      const mapped = rpcFailure(completed)
      return errorResponse(mapped?.status ?? 500, mapped?.message ?? 'Something went wrong. Please try again.')
    }
  } else {
    // Release the claim (token-guarded; retry possible after the cooldown)
    // and make sure a blank manual-entry draft exists — without ever
    // overwriting content the participant has already written by hand. The
    // response flags this as not-AI-generated.
    await failExtraction(client, state.interview.id, claimToken)
    const existing = await loadProfile(client, context.membershipId)
    if (!existing || isProfileBlank(profileFieldsOf(existing))) {
      await upsertProfileDraft(client, {
        membership_id: context.membershipId,
        interview_id: state.interview.id,
        ...EMPTY_PROFILE_FIELDS,
      })
    }
  }

  const profile = await loadProfile(client, context.membershipId)
  if (!profile) return errorResponse(500, 'Something went wrong. Please try again.')
  const response: ExtractResponse = { profile, extractionFailed, aiAvailable }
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

    return await handleExtract(session.client, session.userId, fireworksClientFromEnv(), { slug })
  } catch (error) {
    // Log the error class only: never request bodies, tokens, keys or messages.
    logEvent('endpoint_exception', { endpoint: 'interview/extract', errorName: errorName(error) })
    return errorResponse(500, 'Something went wrong. Please try again.')
  }
}
