/**
 * POST /api/interview/turn
 *
 * One interview turn: saves the participant's answer (if any), then decides
 * and persists the next question, or completes the interview. Every write goes
 * through the migration 0005 transition functions under the caller's JWT, so
 * ownership, sequencing, the two-follow-up cap and completion are enforced by
 * the database, not by this code.
 *
 * Interruption safety: the answer is persisted FIRST, in its own committed
 * transaction. If the AI request then fails, the turn returns
 * requiresRetry: true and the saved answer is never lost or duplicated; a
 * retry re-enters at the question decision only.
 *
 * When no Fireworks key is configured at all, the follow-up decision is
 * skipped and the next core question is asked, so a missing key never
 * dead-ends an interview (follow-ups require AI; core questions do not).
 */

import {
  CORE_QUESTIONS,
  interviewPhase,
  nextQuestionPosition,
  normalizeAnswer,
  pendingQuestion,
  validateAnswer,
} from '../../src/interviews/logic.js'
import {
  RPC_CONFLICT,
  appendAnswer,
  appendQuestion,
  completeInterview,
  startInterview,
  type RpcResult,
} from '../../src/interviews/rpc.js'
import type { Interview, InterviewMessage } from '../../src/interviews/types.js'
import { describeLlmError, fireworksClientFromEnv, type LlmClient } from '../../server/fireworks.js'
import {
  errorResponse,
  jsonResponse,
  optionalText,
  optionalUuid,
  readJsonBody,
  requireSlug,
  rpcFailure,
} from '../../server/http.js'
import {
  loadInterviewState,
  loadParticipantContext,
  type ParticipantContext,
} from '../../server/participant.js'
import { followUpSystemPrompt, transcriptForModel } from '../../server/prompts.js'
import { errorName, logEvent } from '../../server/log.js'
import { allowRequest } from '../../server/rateLimit.js'
import { FOLLOW_UP_DECISION_SCHEMA, validateFollowUpDecision } from '../../server/schemas.js'
import { userClientFromRequest, type UserClient } from '../../server/session.js'

export type TurnResponse = {
  status: 'in_progress' | 'completed'
  currentCoreIndex: number
  followUpsUsed: number
  coreQuestionCount: number
  requiresRetry: boolean
  /** False when no Fireworks key is configured: AI follow-ups are unavailable and only the six core questions are asked. */
  followUpsAvailable: boolean
  messages: Array<{
    id: string
    role: 'question' | 'answer'
    coreIndex: number
    followUpIndex: number
    content: string
    sequenceNumber: number
    createdAt: string
  }>
}

function turnResponse(
  interview: Interview,
  messages: readonly InterviewMessage[],
  requiresRetry: boolean,
  followUpsAvailable: boolean,
): Response {
  const body: TurnResponse = {
    status: interview.status,
    currentCoreIndex: interview.current_core_index,
    followUpsUsed: interview.follow_ups_used,
    coreQuestionCount: CORE_QUESTIONS.length,
    requiresRetry,
    followUpsAvailable,
    messages: messages.map((message) => ({
      id: message.id,
      role: message.role,
      coreIndex: message.core_index,
      followUpIndex: message.follow_up_index,
      content: message.content,
      sequenceNumber: message.sequence_number,
      createdAt: message.created_at,
    })),
  }
  return jsonResponse(200, body)
}

/** Maps a failed append/complete call; RPC_CONFLICT means a concurrent request already did the work. */
function appendFailure(result: RpcResult<null>): Response | null {
  if (result.ok || result.code === RPC_CONFLICT) return null
  const mapped = rpcFailure(result)
  return errorResponse(mapped?.status ?? 500, mapped?.message ?? 'Something went wrong. Please try again.')
}

export async function handleTurn(
  client: UserClient,
  userId: string,
  llm: LlmClient | null,
  body: { slug: string; questionMessageId: string | null; answerText: string | null },
): Promise<Response> {
  if (!allowRequest(userId)) {
    return errorResponse(429, 'You’re doing that too quickly. Wait a moment and try again.')
  }

  const followUpsAvailable = llm !== null

  const context: ParticipantContext = await loadParticipantContext(client, userId, body.slug)
  if (!context.ok) return errorResponse(context.status, context.message)

  let state = await loadInterviewState(client, context.membershipId)

  // No interview yet: create it atomically with its first core question.
  if (!state.interview) {
    const started = await startInterview(client, context.membershipId, CORE_QUESTIONS[0])
    if (!started.ok) {
      const mapped = rpcFailure(started)
      return errorResponse(mapped?.status ?? 500, mapped?.message ?? 'Something went wrong. Please try again.')
    }
    state = await loadInterviewState(client, context.membershipId)
  }

  let interview: Interview = state.interview!
  let messages: InterviewMessage[] = state.messages

  // Save the submitted answer first, before any AI request.
  if (body.answerText !== null) {
    const answerError = validateAnswer(body.answerText)
    if (answerError) return errorResponse(400, answerError)

    if (interviewPhase(interview, messages) === 'completed') {
      return errorResponse(409, 'This interview is already complete.')
    }

    if (interviewPhase(interview, messages) === 'awaiting_answer') {
      const pending = pendingQuestion(interview, messages)!
      // A stale or missing question id means the client is out of step with
      // the server: return the real pending question below instead of saving.
      if (body.questionMessageId !== null && pending.id === body.questionMessageId) {
        const saved = await appendAnswer(
          client,
          interview.id,
          pending.id,
          normalizeAnswer(body.answerText),
        )
        if (!saved.ok && saved.code !== RPC_CONFLICT) {
          // RPC_CONFLICT: a concurrent request already saved this answer;
          // resync below and continue. Anything else is a real failure.
          const mapped = rpcFailure(saved)
          return errorResponse(
            mapped?.status ?? 500,
            mapped?.message ?? 'Something went wrong. Please try again.',
          )
        }
        const refreshed = await loadInterviewState(client, context.membershipId)
        interview = refreshed.interview!
        messages = refreshed.messages
      }
    }
    // phase 'awaiting_question': the answer was already saved (the retry
    // path after an interrupted AI request); continue to the next question.
  }

  const phase = interviewPhase(interview, messages)

  if (phase === 'completed') {
    return turnResponse(interview, messages, false, followUpsAvailable)
  }
  if (phase === 'awaiting_answer') {
    // A question is pending: nothing to decide, the participant just needs it.
    return turnResponse(interview, messages, false, followUpsAvailable)
  }

  // phase 'awaiting_question': decide the next question (or complete).

  // The database caps follow-ups at two; when the cap is reached there is
  // nothing for the model to decide, so no tokens are spent.
  let askFollowUp = false
  let followUpQuestion = ''
  if (llm && nextQuestionPosition(interview, true) !== null) {
    const decision = await llm.completeJson(
      {
        system: followUpSystemPrompt(context.hackathon),
        messages: transcriptForModel(messages),
        jsonSchema: FOLLOW_UP_DECISION_SCHEMA,
        maxTokens: 256,
      },
      validateFollowUpDecision,
    )
    if (!decision.ok) {
      // Content-free diagnostics only (kind, status, codes, counts, model).
      logEvent('fireworks_followup_failed', {
        endpoint: 'interview/turn',
        ...describeLlmError(decision.error),
      })
      // Transient AI failure. The answer (if any) is already saved and
      // nothing else changed: return the state and let the client retry.
      return turnResponse(interview, messages, true, followUpsAvailable)
    }
    askFollowUp = decision.value.ask_follow_up
    // Trim again here: never rely on the validator alone for sanitisation.
    followUpQuestion = decision.value.question.trim()
  }

  if (askFollowUp) {
    const position = nextQuestionPosition(interview, true)
    if (position) {
      const appended = await appendQuestion(
        client,
        interview.id,
        position.coreIndex,
        position.followUpIndex,
        followUpQuestion,
      )
      const failure = appendFailure(appended)
      if (failure) return failure
      const refreshed = await loadInterviewState(client, context.membershipId)
      return turnResponse(refreshed.interview!, refreshed.messages, false, followUpsAvailable)
    }
    // Cap reached between the check and now (concurrent turn): fall through
    // to the next core question.
  }

  const corePosition = nextQuestionPosition(interview, false)
  if (corePosition) {
    const appended = await appendQuestion(
      client,
      interview.id,
      corePosition.coreIndex,
      0,
      CORE_QUESTIONS[corePosition.coreIndex],
    )
    const failure = appendFailure(appended)
    if (failure) return failure
    const refreshed = await loadInterviewState(client, context.membershipId)
    return turnResponse(refreshed.interview!, refreshed.messages, false, followUpsAvailable)
  }

  // All six core questions answered and no further question is allowed:
  // complete the interview (idempotent, so a concurrent completion is fine).
  const completed = await completeInterview(client, interview.id)
  const failure = appendFailure(completed)
  if (failure) return failure
  const refreshed = await loadInterviewState(client, context.membershipId)
  return turnResponse(refreshed.interview!, refreshed.messages, false, followUpsAvailable)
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

    const rawQuestionId = body.value.questionMessageId
    const questionMessageId = rawQuestionId === undefined || rawQuestionId === null ? null : optionalUuid(rawQuestionId)
    if (questionMessageId === null && rawQuestionId !== undefined && rawQuestionId !== null) {
      return errorResponse(400, 'That request wasn’t understood. Try again.')
    }

    const rawAnswer = body.value.answerText
    const answerText = rawAnswer === undefined || rawAnswer === null ? null : optionalText(rawAnswer)
    if (answerText === null && rawAnswer !== undefined && rawAnswer !== null) {
      return errorResponse(400, 'That request wasn’t understood. Try again.')
    }
    if (answerText !== null && questionMessageId === null) {
      return errorResponse(400, 'Refresh the page and try again.')
    }

    return await handleTurn(session.client, session.userId, fireworksClientFromEnv(), {
      slug,
      questionMessageId,
      answerText,
    })
  } catch (error) {
    // Log the error class only: never request bodies, tokens, keys or messages.
    logEvent('endpoint_exception', { endpoint: 'interview/turn', errorName: errorName(error) })
    return errorResponse(500, 'Something went wrong. Please try again.')
  }
}
