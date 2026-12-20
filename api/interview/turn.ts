/**
 * POST /api/interview/turn
 *
 * One interview turn in the fixed six-question interview: saves the
 * participant's answer (if any), then appends the next core question, or
 * completes the interview after the sixth answer. No AI is involved: the six
 * approved core questions are asked in order, one at a time. Every write goes
 * through the migration 0005 transition functions under the caller's JWT, so
 * ownership, sequencing and completion are enforced by the database.
 *
 * Interruption safety: the answer is persisted FIRST, in its own committed
 * transaction. If appending the next question then fails, the error is
 * returned and the saved answer is never lost or duplicated; the next call
 * (with no answer) resumes by appending the next question.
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
import { errorName, logEvent } from '../../server/log.js'
import { allowRequest } from '../../server/rateLimit.js'
import { userClientFromRequest, type UserClient } from '../../server/session.js'

export type TurnResponse = {
  status: 'in_progress' | 'completed'
  currentCoreIndex: number
  coreQuestionCount: number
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

function turnResponse(interview: Interview, messages: readonly InterviewMessage[]): Response {
  const body: TurnResponse = {
    status: interview.status,
    currentCoreIndex: interview.current_core_index,
    coreQuestionCount: CORE_QUESTIONS.length,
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
  body: { slug: string; questionMessageId: string | null; answerText: string | null },
): Promise<Response> {
  if (!allowRequest(userId)) {
    return errorResponse(429, 'You’re doing that too quickly. Wait a moment and try again.')
  }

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

  // Save the submitted answer first, before anything else changes.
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
    // phase 'awaiting_question': the answer was already saved (the resume
    // path after an interrupted turn); continue to the next question.
  }

  const phase = interviewPhase(interview, messages)

  if (phase === 'completed' || phase === 'awaiting_answer') {
    // Completed, or a question is pending: nothing to append.
    return turnResponse(interview, messages)
  }

  // phase 'awaiting_question': append the next core question, in order.
  const next = nextQuestionPosition(interview)
  if (next) {
    const appended = await appendQuestion(client, interview.id, next.coreIndex, 0, CORE_QUESTIONS[next.coreIndex])
    const failure = appendFailure(appended)
    if (failure) return failure
    const refreshed = await loadInterviewState(client, context.membershipId)
    return turnResponse(refreshed.interview!, refreshed.messages)
  }

  // The sixth core question is answered: complete the interview (idempotent,
  // so a concurrent completion is fine). Profile extraction follows.
  const completed = await completeInterview(client, interview.id)
  const failure = appendFailure(completed)
  if (failure) return failure
  const refreshed = await loadInterviewState(client, context.membershipId)
  return turnResponse(refreshed.interview!, refreshed.messages)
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

    return await handleTurn(session.client, session.userId, { slug, questionMessageId, answerText })
  } catch (error) {
    // Log the error class only: never request bodies, tokens, keys or messages.
    logEvent('endpoint_exception', { endpoint: 'interview/turn', errorName: errorName(error) })
    return errorResponse(500, 'Something went wrong. Please try again.')
  }
}
