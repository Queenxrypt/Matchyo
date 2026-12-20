import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CORE_QUESTIONS } from '../../src/interviews/logic'
import type { FollowUpDecision } from '../schemas'
import type { LlmClient } from '../fireworks'
import { jsonBody, makeFakeClient, rpcArgs, rpcNames, type RpcImpl, type TableResult, type TableSpec } from '../testSupport'
import { handleTurn, POST } from '../../api/interview/turn'

type TurnBody = {
  status: string
  requiresRetry: boolean
  followUpsAvailable: boolean
  message?: string
  messages: Array<{ id: string; role: string; content: string; sequenceNumber: number }>
}

/**
 * Unit tests for the interview turn endpoint with a fake Supabase client and
 * a fake LLM client. They cover the orchestration guarantees: answer saved
 * before any AI call, interruption and retry safety, duplicate and concurrent
 * turns, the follow-up cap and completion. The database transition functions
 * themselves are verified by the integration suite.
 */

// POST-level tests mock the session and Fireworks factories; handleTurn tests
// call the handler directly with injected fakes.
const postState = vi.hoisted(() => ({
  session: { ok: true, client: null as unknown, userId: 'u-post' } as unknown,
}))
vi.mock('../session', () => ({ userClientFromRequest: vi.fn(() => postState.session) }))
vi.mock('../fireworks', async (importOriginal) => ({
  // Keep the real helpers (describeLlmError); only the env factory is faked.
  ...(await importOriginal<typeof import('../fireworks')>()),
  fireworksClientFromEnv: vi.fn(() => null),
}))

const hackathon = {
  id: 'h1',
  slug: 'demo-athon',
  name: 'Demo Athon',
  organiser: 'Org',
  description: 'A demo event.',
  starts_at: null,
  ends_at: null,
  registration_deadline: null,
  submission_deadline: null,
  prize_pool: null,
  prizes: null,
  tracks: [],
  required_technologies: [],
  eligibility: null,
  official_url: 'https://example.com',
  timezone: 'UTC',
  status: 'published',
  membership_closed: false,
  created_by: null,
  created_at: '2026-12-19T10:00:00Z',
  updated_at: '2026-12-19T10:00:00Z',
}

const membership = { id: 'm1', user_id: 'u', hackathon_id: 'h1', joined_at: '2026-12-19T10:00:00Z' }

const interviewRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'i1',
  membership_id: 'm1',
  status: 'in_progress',
  current_core_index: 0,
  follow_ups_used: 0,
  started_at: '2026-12-19T10:00:00Z',
  completed_at: null,
  updated_at: '2026-12-19T10:00:00Z',
  ...overrides,
})

const msg = (overrides: Record<string, unknown> = {}) => ({
  id: 'q1',
  interview_id: 'i1',
  sequence_number: 1,
  role: 'question',
  core_index: 0,
  follow_up_index: 0,
  content: CORE_QUESTIONS[0],
  created_at: '2026-12-19T10:00:00Z',
  ...overrides,
})

const answer = (overrides: Record<string, unknown> = {}) => msg({ id: 'a1', role: 'answer', sequence_number: 2, ...overrides })

function tables(
  interviews: TableResult | TableResult[],
  messageLoads: TableResult[],
): Record<string, TableSpec> {
  return {
    hackathons: { row: hackathon },
    hackathon_memberships: { rows: [membership] },
    interviews,
    interview_messages: messageLoads,
  }
}

function fakeLlm(result: { ok: true; value: FollowUpDecision } | { ok: false; error: { kind: string } }) {
  const completeJson = vi.fn(async () => result)
  return { client: { completeJson } as unknown as LlmClient, completeJson }
}

let userCounter = 0
const nextUser = () => `u-turn-${++userCounter}`

beforeEach(() => {
  vi.clearAllMocks()
  postState.session = { ok: true, client: null, userId: 'u-post' }
})

describe('handleTurn — starting and resuming', () => {
  it('starts a new interview atomically with the first core question', async () => {
    const { client, rpc } = makeFakeClient(
      // interviews is loaded twice: before the start (none) and after it.
      tables([{ row: null }, { row: interviewRow() }], [{ rows: [msg()] }]),
      async (fn) => (fn === 'interview_start' ? { data: 'i1' } : {}),
    )
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: null,
      answerText: null,
    })
    expect(res.status).toBe(200)
    expect(rpcArgs(rpc, 'interview_start')).toEqual({
      p_membership_id: 'm1',
      p_first_question: CORE_QUESTIONS[0],
    })
    const body = await jsonBody<TurnBody>(res)
    expect(body.requiresRetry).toBe(false)
    expect(body.followUpsAvailable).toBe(false)
    expect(body.messages).toHaveLength(1)
    expect(body.messages[0]).toMatchObject({ role: 'question', content: CORE_QUESTIONS[0], sequenceNumber: 1 })
  })

  it('returns the pending question on resume without calling the AI', async () => {
    const llm = fakeLlm({ ok: true, value: { ask_follow_up: true, question: 'never asked' } })
    const { client } = makeFakeClient(tables({ row: interviewRow() }, [{ rows: [msg()] }]))
    const res = await handleTurn(client, nextUser(), llm.client, {
      slug: 'demo-athon',
      questionMessageId: null,
      answerText: null,
    })
    expect(res.status).toBe(200)
    expect(llm.completeJson).not.toHaveBeenCalled()
    expect((await jsonBody<TurnBody>(res)).messages).toHaveLength(1)
  })

  it('resumes after an interrupted AI request (no answer text) by asking the next question', async () => {
    const llm = fakeLlm({ ok: true, value: { ask_follow_up: false, question: '' } })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [
        { rows: [msg(), answer()] },
        { rows: [msg(), answer(), msg({ id: 'q2', sequence_number: 3, content: CORE_QUESTIONS[1] })] },
      ]),
    )
    const res = await handleTurn(client, nextUser(), llm.client, {
      slug: 'demo-athon',
      questionMessageId: null,
      answerText: null,
    })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['interview_append_question'])
    expect(rpcArgs(rpc, 'interview_append_question')).toMatchObject({ p_core_index: 1, p_follow_up_index: 0 })
  })

  it('returns 404 when the hackathon is not available', async () => {
    const { client, rpc } = makeFakeClient({ hackathons: { row: null } })
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: null,
      answerText: null,
    })
    expect(res.status).toBe(404)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns 404 when the participant has not joined the hackathon', async () => {
    const { client } = makeFakeClient({
      hackathons: { row: hackathon },
      hackathon_memberships: { rows: [] },
    })
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: null,
      answerText: null,
    })
    expect(res.status).toBe(404)
    expect((await jsonBody<TurnBody>(res)).message).toMatch(/Join this hackathon/)
  })
})

describe('handleTurn — answering and follow-ups', () => {
  it('saves the answer before calling Fireworks, then appends the follow-up', async () => {
    const events: string[] = []
    const rpcImpl: RpcImpl = async (fn) => {
      events.push(`rpc:${fn}`)
      return {}
    }
    const llm = fakeLlm({ ok: true, value: { ask_follow_up: true, question: '  Which stack?  ' } })
    const original = llm.completeJson.getMockImplementation()
    llm.completeJson.mockImplementation(async () => {
      events.push('llm')
      return original!()
    })

    const followUp = msg({ id: 'f1', sequence_number: 3, follow_up_index: 1, content: 'Which stack?' })
    const { client, rpc } = makeFakeClient(
      // Three transcript loads: initial, after the answer save, after the follow-up.
      tables(
        { row: interviewRow() },
        [{ rows: [msg()] }, { rows: [msg(), answer()] }, { rows: [msg(), answer(), followUp] }],
      ),
      rpcImpl,
    )
    const res = await handleTurn(client, nextUser(), llm.client, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: '  I build interfaces.  ',
    })
    expect(res.status).toBe(200)
    expect(events).toEqual(['rpc:interview_append_answer', 'llm', 'rpc:interview_append_question'])
    expect(rpcArgs(rpc, 'interview_append_answer')).toEqual({
      p_interview_id: 'i1',
      p_question_message_id: 'q1',
      p_content: 'I build interfaces.',
    })
    expect(rpcArgs(rpc, 'interview_append_question')).toEqual({
      p_interview_id: 'i1',
      p_core_index: 0,
      p_follow_up_index: 1,
      p_content: 'Which stack?',
    })
    const body = await jsonBody<TurnBody>(res)
    expect(body.requiresRetry).toBe(false)
    expect(body.followUpsAvailable).toBe(true)
    expect(body.messages).toHaveLength(3)
  })

  it('moves to the next core question when the model declines a follow-up', async () => {
    const llm = fakeLlm({ ok: true, value: { ask_follow_up: false, question: '' } })
    const { client, rpc } = makeFakeClient(
      tables(
        { row: interviewRow() },
        [
          { rows: [msg()] },
          { rows: [msg(), answer()] },
          { rows: [msg(), answer(), msg({ id: 'q2', sequence_number: 3, content: CORE_QUESTIONS[1] })] },
        ],
      ),
    )
    const res = await handleTurn(client, nextUser(), llm.client, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'I build interfaces.',
    })
    expect(res.status).toBe(200)
    expect(rpcArgs(rpc, 'interview_append_question')).toEqual({
      p_interview_id: 'i1',
      p_core_index: 1,
      p_follow_up_index: 0,
      p_content: CORE_QUESTIONS[1],
    })
  })

  it('enforces the two-follow-up cap: after two follow-ups the model is not consulted and the next core question is asked', async () => {
    const llm = fakeLlm({ ok: true, value: { ask_follow_up: true, question: 'should not be asked' } })
    const { client, rpc } = makeFakeClient(
      tables(
        { row: interviewRow({ current_core_index: 1, follow_ups_used: 2 }) },
        [
          { rows: [msg({ core_index: 1, follow_up_index: 2 })] },
          { rows: [msg({ core_index: 1, follow_up_index: 2 }), answer({ core_index: 1, follow_up_index: 2 })] },
          { rows: [msg({ core_index: 1, follow_up_index: 2 }), answer({ core_index: 1, follow_up_index: 2 })] },
        ],
      ),
    )
    const res = await handleTurn(client, nextUser(), llm.client, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'More detail.',
    })
    expect(res.status).toBe(200)
    expect(llm.completeJson).not.toHaveBeenCalled()
    expect(rpcArgs(rpc, 'interview_append_question')).toEqual({
      p_interview_id: 'i1',
      p_core_index: 2,
      p_follow_up_index: 0,
      p_content: CORE_QUESTIONS[2],
    })
  })

  it('completes the interview after the sixth core question is answered', async () => {
    const llm = fakeLlm({ ok: true, value: { ask_follow_up: false, question: '' } })
    const { client, rpc } = makeFakeClient(
      // Three loads: initial, after the answer, after completion.
      tables(
        [
          { row: interviewRow({ current_core_index: 5, follow_ups_used: 0 }) },
          { row: interviewRow({ current_core_index: 5, follow_ups_used: 0 }) },
          {
            row: interviewRow({
              status: 'completed',
              current_core_index: 5,
              follow_ups_used: 0,
              completed_at: '2026-12-19T11:00:00Z',
            }),
          },
        ],
        [
          { rows: [msg({ core_index: 5 })] },
          { rows: [msg({ core_index: 5 }), answer({ core_index: 5 })] },
          { rows: [msg({ core_index: 5 }), answer({ core_index: 5 })] },
        ],
      ),
      async (fn) => (fn === 'interview_complete' ? { data: null } : {}),
    )
    const res = await handleTurn(client, nextUser(), llm.client, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'Teammates who communicate clearly.',
    })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['interview_append_answer', 'interview_complete'])
    expect(llm.completeJson).toHaveBeenCalledTimes(1)
    const body = await jsonBody<TurnBody>(res)
    expect(body.status).toBe('completed')
    expect(body.requiresRetry).toBe(false)
  })

  it('falls back to the next core question when no AI client is configured', async () => {
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [{ rows: [msg()] }, { rows: [msg(), answer()] }, { rows: [] }]),
    )
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'I build interfaces.',
    })
    expect(res.status).toBe(200)
    expect(rpcArgs(rpc, 'interview_append_question')).toMatchObject({
      p_core_index: 1,
      p_follow_up_index: 0,
      p_content: CORE_QUESTIONS[1],
    })
    const body = await jsonBody<TurnBody>(res)
    expect(body.requiresRetry).toBe(false)
    expect(body.followUpsAvailable).toBe(false)
  })
})

describe('handleTurn — failures, duplicates and stale state', () => {
  it('keeps the saved answer and asks for a retry when Fireworks fails', async () => {
    const llm = fakeLlm({ ok: false, error: { kind: 'network' } })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [{ rows: [msg()] }, { rows: [msg(), answer()] }]),
    )
    const res = await handleTurn(client, nextUser(), llm.client, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'I build interfaces.',
    })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['interview_append_answer'])
    const body = await jsonBody<TurnBody>(res)
    expect(body.requiresRetry).toBe(true)
    expect(body.messages).toHaveLength(2)
    expect(body.messages[1]).toMatchObject({ role: 'answer', content: CORE_QUESTIONS[0] })
  })

  it('treats a duplicate answer (concurrent save) as already saved and continues', async () => {
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [{ rows: [msg()] }, { rows: [msg(), answer()] }, { rows: [] }]),
      async (fn) => (fn === 'interview_append_answer' ? { error: { code: '22023' } } : {}),
    )
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'I build interfaces.',
    })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['interview_append_answer', 'interview_append_question'])
  })

  it('returns the pending question without saving when the submitted question id is stale', async () => {
    const { client, rpc } = makeFakeClient(tables({ row: interviewRow() }, [{ rows: [msg()] }]))
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: '00000000-0000-0000-0000-000000000000',
      answerText: 'An answer for an old question.',
    })
    expect(res.status).toBe(200)
    expect(rpc).not.toHaveBeenCalled()
    expect((await jsonBody<TurnBody>(res)).messages[0].id).toBe('q1')
  })

  it('maps a forbidden answer save to 404', async () => {
    const { client } = makeFakeClient(
      tables({ row: interviewRow() }, [{ rows: [msg()] }]),
      async () => ({ error: { code: '42501' } }),
    )
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'I build interfaces.',
    })
    expect(res.status).toBe(404)
  })

  it('rejects a blank answer with 400 and saves nothing', async () => {
    const { client, rpc } = makeFakeClient(tables({ row: interviewRow() }, [{ rows: [msg()] }]))
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: '   ',
    })
    expect(res.status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects answering a completed interview with 409', async () => {
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow({ status: 'completed' }) }, [{ rows: [msg(), answer()] }]),
    )
    const res = await handleTurn(client, nextUser(), null, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'Too late.',
    })
    expect(res.status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('POST /api/interview/turn — request validation', () => {
  it('returns 401 when the session is missing', async () => {
    postState.session = { ok: false, status: 401, message: 'Your session has expired. Sign in and try again.' }
    const res = await POST(new Request('https://matchyo.test/api/interview/turn', { method: 'POST', body: '{}' }))
    expect(res.status).toBe(401)
  })

  it('returns 400 for malformed bodies and missing slugs', async () => {
    const fake = makeFakeClient({ hackathons: { row: null } })
    postState.session = { ok: true, client: fake.client, userId: 'u-post-2' }
    const badJson = await POST(new Request('https://matchyo.test/api/interview/turn', { method: 'POST', body: 'not json' }))
    expect(badJson.status).toBe(400)
    const noSlug = await POST(new Request('https://matchyo.test/api/interview/turn', { method: 'POST', body: '{}' }))
    expect(noSlug.status).toBe(400)
  })

  it('returns 400 when an answer arrives without its question id', async () => {
    const fake = makeFakeClient({ hackathons: { row: null } })
    postState.session = { ok: true, client: fake.client, userId: 'u-post-3' }
    const res = await POST(
      new Request('https://matchyo.test/api/interview/turn', {
        method: 'POST',
        body: JSON.stringify({ slug: 'demo-athon', answerText: 'An answer' }),
      }),
    )
    expect(res.status).toBe(400)
  })

  it('logs an unexpected exception with the error class only and returns the generic 500', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // A null client makes the handler throw a TypeError mid-request.
    postState.session = { ok: true, client: null, userId: 'u-post-secret-id' }
    const res = await POST(
      new Request('https://matchyo.test/api/interview/turn', {
        method: 'POST',
        body: JSON.stringify({ slug: 'demo-athon' }),
      }),
    )
    expect(res.status).toBe(500)
    const lines = warn.mock.calls.map((call) => String(call[0]))
    const logged = lines.map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(logged).toContainEqual({ event: 'endpoint_exception', endpoint: 'interview/turn', errorName: 'TypeError' })
    const all = lines.join('\n')
    expect(all).not.toContain('demo-athon')
    expect(all).not.toContain('u-post-secret-id')
    warn.mockRestore()
  })
})

describe('handleTurn — Fireworks failure diagnostics', () => {
  it('logs a content-free line when the follow-up decision fails, and keeps the retry response', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const llm = {
      completeJson: vi.fn(async () => ({
        ok: false as const,
        error: {
          kind: 'truncated' as const,
          diagnostics: {
            model: 'accounts/fireworks/models/deepseek-v4p1-flash',
            attempt: 1,
            status: 200,
            finishReason: 'length',
            contentLength: 0,
            hasReasoningContent: true,
            promptTokens: 812,
            completionTokens: 256,
            reasoningTokens: 256,
          },
        },
      })),
    }
    const userId = nextUser()
    const { client } = makeFakeClient(
      tables({ row: interviewRow() }, [{ rows: [msg()] }, { rows: [msg(), answer({ content: 'My secret answer.' })] }]),
    )
    const res = await handleTurn(client, userId, llm as unknown as LlmClient, {
      slug: 'demo-athon',
      questionMessageId: 'q1',
      answerText: 'My secret answer.',
    })
    // Response contract unchanged: 200 with requiresRetry.
    expect(res.status).toBe(200)
    expect((await jsonBody<TurnBody>(res)).requiresRetry).toBe(true)

    const lines = warn.mock.calls.map((call) => String(call[0]))
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0])).toEqual({
      event: 'fireworks_followup_failed',
      endpoint: 'interview/turn',
      kind: 'truncated',
      model: 'accounts/fireworks/models/deepseek-v4p1-flash',
      attempt: 1,
      status: 200,
      finishReason: 'length',
      contentLength: 0,
      hasReasoningContent: true,
      promptTokens: 812,
      completionTokens: 256,
      reasoningTokens: 256,
    })
    expect(lines[0]).not.toContain('secret answer')
    expect(lines[0]).not.toContain('demo-athon')
    expect(lines[0]).not.toContain(userId)
    expect(lines[0]).not.toContain(CORE_QUESTIONS[0])
    warn.mockRestore()
  })
})
