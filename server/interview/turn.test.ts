import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CORE_QUESTIONS } from '../../src/interviews/logic'
import type { UserClient } from '../session'
import { jsonBody } from '../testSupport'
import { handleTurn, POST } from '../../api/interview/turn'

/**
 * Tests for the fixed six-question interview turn endpoint. A small in-memory
 * fake reproduces the migration 0005 transition functions (start, answer,
 * next question, complete) with their sequencing checks, so the whole flow —
 * six questions in order, answer persistence, resume after interruption and
 * completion after question six — runs end to end without a database. The
 * real functions are covered by the live integration suite.
 */

const postState = vi.hoisted(() => ({
  session: { ok: true, client: null as unknown, userId: 'u-post' } as unknown,
}))
vi.mock('../session', () => ({ userClientFromRequest: vi.fn(() => postState.session) }))

type TurnBody = {
  status: 'in_progress' | 'completed'
  currentCoreIndex: number
  coreQuestionCount: number
  message?: string
  messages: Array<{ id: string; role: 'question' | 'answer'; coreIndex: number; followUpIndex: number; content: string; sequenceNumber: number }>
}

type Row = Record<string, unknown>

type FakeDbOptions = {
  joined?: boolean
  hackathonAvailable?: boolean
  /** Make the next call(s) to these RPCs fail with the given error code. */
  failNext?: Partial<Record<string, string>>
}

/**
 * In-memory stand-in for the user-scoped Supabase client: table reads via a
 * chainable, thenable query builder and the four interview transition
 * functions with the same sequencing rules as migration 0005.
 */
function fakeDb(options: FakeDbOptions = {}) {
  const { joined = true, hackathonAvailable = true } = options
  const failNext: Record<string, string | undefined> = { ...options.failNext }
  const hackathon = { id: 'h1', slug: 'demo-athon', name: 'Demo Athon' }
  const membership = { id: 'm1', user_id: 'u1', hackathon_id: 'h1', joined_at: '2026-12-20T10:00:00Z' }
  let interview: Row | null = null
  const messages: Row[] = []
  let seq = 0
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []

  const message = (role: 'question' | 'answer', coreIndex: number, content: string): Row => {
    seq += 1
    return {
      id: `msg-${seq}`,
      interview_id: 'i1',
      sequence_number: seq,
      role,
      core_index: coreIndex,
      follow_up_index: 0,
      content,
      created_at: '2026-12-20T10:00:00Z',
    }
  }
  const last = () => messages[messages.length - 1]

  const tableResult = (table: string, single: boolean) => {
    switch (table) {
      case 'hackathons':
        return { data: hackathonAvailable ? hackathon : null, error: null }
      case 'hackathon_memberships':
        return { data: joined ? [membership] : [], error: null }
      case 'interviews':
        return { data: interview ? { ...interview } : null, error: null }
      case 'interview_messages':
        return { data: messages.map((m) => ({ ...m })), error: null }
      default:
        return { data: single ? null : [], error: null }
    }
  }

  const from = (table: string) => {
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.eq = () => chain
    chain.order = () => chain
    chain.maybeSingle = () => Promise.resolve(tableResult(table, true))
    chain.then = (onFulfilled?: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) =>
      Promise.resolve(tableResult(table, false)).then(onFulfilled, onRejected)
    return chain
  }

  const fail = (code: string) => ({ data: null, error: { code, message: 'rejected' } })

  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    rpcCalls.push({ fn, args })
    const forced = failNext[fn]
    if (forced) {
      failNext[fn] = undefined
      return fail(forced)
    }
    switch (fn) {
      case 'interview_start': {
        if (!interview) {
          interview = { id: 'i1', membership_id: 'm1', status: 'in_progress', current_core_index: 0, follow_ups_used: 0 }
          messages.push(message('question', 0, String(args.p_first_question)))
        }
        return { data: 'i1', error: null }
      }
      case 'interview_append_answer': {
        const pending = last()
        if (!interview || interview.status !== 'in_progress') return fail('22023')
        if (!pending || pending.role !== 'question' || pending.id !== args.p_question_message_id) return fail('22023')
        messages.push(message('answer', pending.core_index as number, String(args.p_content)))
        return { data: null, error: null }
      }
      case 'interview_append_question': {
        if (!interview || interview.status !== 'in_progress') return fail('22023')
        const prev = last()
        if (!prev || prev.role !== 'answer') return fail('22023')
        if (args.p_follow_up_index !== 0) return fail('22023')
        if (args.p_core_index !== (interview.current_core_index as number) + 1) return fail('22023')
        interview.current_core_index = args.p_core_index
        messages.push(message('question', args.p_core_index as number, String(args.p_content)))
        return { data: null, error: null }
      }
      case 'interview_complete': {
        if (!interview) return fail('42501')
        const answered = new Set(messages.filter((m) => m.role === 'answer').map((m) => m.core_index))
        if (answered.size < 6) return fail('22023')
        interview.status = 'completed'
        return { data: null, error: null }
      }
      default:
        return fail('42883')
    }
  })

  return {
    client: { from, rpc } as unknown as UserClient,
    rpc,
    rpcCalls,
    messages,
    get interview() {
      return interview
    },
  }
}

let userCounter = 0
const nextUser = () => `u-turn-${++userCounter}`

async function turn(
  db: ReturnType<typeof fakeDb>,
  userId: string,
  questionMessageId: string | null = null,
  answerText: string | null = null,
) {
  const res = await handleTurn(db.client, userId, { slug: 'demo-athon', questionMessageId, answerText })
  return { res, body: await jsonBody<TurnBody>(res) }
}

const pendingOf = (body: TurnBody) => body.messages[body.messages.length - 1]

beforeEach(() => {
  vi.clearAllMocks()
  postState.session = { ok: true, client: null, userId: 'u-post' }
})

describe('handleTurn — the fixed six-question interview', () => {
  it('runs all six core questions in order, one at a time, then completes', async () => {
    const db = fakeDb()
    const user = nextUser()

    // Start: the interview is created with the first core question.
    let { res, body } = await turn(db, user)
    expect(res.status).toBe(200)
    expect(body.status).toBe('in_progress')
    expect(body.coreQuestionCount).toBe(6)
    expect(body.messages).toHaveLength(1)
    expect(pendingOf(body)).toMatchObject({ role: 'question', content: CORE_QUESTIONS[0], coreIndex: 0 })

    for (let core = 0; core < 6; core++) {
      const pending = pendingOf(body)
      expect(pending.role).toBe('question')
      expect(pending.content).toBe(CORE_QUESTIONS[core])
      ;({ res, body } = await turn(db, user, pending.id, `  Answer ${core + 1}  `))
      expect(res.status).toBe(200)
      if (core < 5) {
        // The next core question is appended immediately — no follow-ups.
        expect(body.status).toBe('in_progress')
        expect(pendingOf(body)).toMatchObject({ role: 'question', content: CORE_QUESTIONS[core + 1], coreIndex: core + 1 })
      }
    }

    // After the sixth answer the interview is completed.
    expect(body.status).toBe('completed')
    expect(db.interview?.status).toBe('completed')

    // Transcript: six questions and six answers, alternating, in order.
    expect(body.messages.map((m) => m.role)).toEqual([
      'question', 'answer', 'question', 'answer', 'question', 'answer',
      'question', 'answer', 'question', 'answer', 'question', 'answer',
    ])
    expect(body.messages.filter((m) => m.role === 'question').map((m) => m.content)).toEqual([...CORE_QUESTIONS])
    expect(body.messages.every((m) => m.followUpIndex === 0)).toBe(true)

    // Answers are persisted, trimmed, against the right questions.
    expect(body.messages.filter((m) => m.role === 'answer').map((m) => m.content)).toEqual([
      'Answer 1', 'Answer 2', 'Answer 3', 'Answer 4', 'Answer 5', 'Answer 6',
    ])

    // No follow-up was ever requested from the database.
    const appendCalls = db.rpcCalls.filter((c) => c.fn === 'interview_append_question')
    expect(appendCalls).toHaveLength(5)
    expect(appendCalls.every((c) => c.args.p_follow_up_index === 0)).toBe(true)
    expect(db.rpcCalls.filter((c) => c.fn === 'interview_complete')).toHaveLength(1)
  })

  it('resumes at the pending question after leaving, without writing anything', async () => {
    const db = fakeDb()
    const user = nextUser()
    let { body } = await turn(db, user)
    for (let core = 0; core < 3; core++) {
      ;({ body } = await turn(db, user, pendingOf(body).id, `Answer ${core + 1}`))
    }
    const callsBefore = db.rpcCalls.length

    // Coming back later: a call with no answer returns the saved state.
    const resumed = await turn(db, user)
    expect(resumed.res.status).toBe(200)
    expect(pendingOf(resumed.body)).toMatchObject({ role: 'question', content: CORE_QUESTIONS[3] })
    expect(resumed.body.messages.filter((m) => m.role === 'answer')).toHaveLength(3)
    expect(db.rpcCalls.length).toBe(callsBefore)
  })

  it('keeps a saved answer when the next question fails to save, then resumes with the next question', async () => {
    // Appending question 2 fails once (an interrupted turn after the answer saved).
    const db = fakeDb({ failNext: { interview_append_question: 'XX000' } })
    const user = nextUser()
    const first = await turn(db, user)
    const interrupted = await turn(db, user, pendingOf(first.body).id, 'My first answer')
    expect(interrupted.res.status).toBe(500)
    // The answer is persisted even though the turn failed.
    expect(db.messages.map((m) => m.role)).toEqual(['question', 'answer'])
    expect(db.messages[1].content).toBe('My first answer')

    // Resume (no answer): the next core question is appended; nothing duplicated.
    const resumed = await turn(db, user)
    expect(resumed.res.status).toBe(200)
    expect(resumed.body.messages.map((m) => m.role)).toEqual(['question', 'answer', 'question'])
    expect(pendingOf(resumed.body)).toMatchObject({ content: CORE_QUESTIONS[1], coreIndex: 1 })
    expect(db.messages.filter((m) => m.role === 'answer')).toHaveLength(1)
  })

  it('saves a question 4 answer with suggestions verbatim and returns it on resume', async () => {
    const db = fakeDb()
    const user = nextUser()
    let { body } = await turn(db, user)
    for (let core = 0; core < 3; core++) {
      ;({ body } = await turn(db, user, pendingOf(body).id, `Answer ${core + 1}`))
    }
    expect(pendingOf(body)).toMatchObject({ content: 'What would you like to contribute to a team?', coreIndex: 3 })

    const composed = "Selected: Frontend development, I'm not sure yet\n\nMostly React."
    ;({ body } = await turn(db, user, pendingOf(body).id, composed))
    expect(pendingOf(body)).toMatchObject({ content: CORE_QUESTIONS[4], coreIndex: 4 })

    const resumed = await turn(db, user)
    const saved = resumed.body.messages.find((m) => m.role === 'answer' && m.coreIndex === 3)
    expect(saved?.content).toBe(composed)
  })

  it('does not save an answer for a stale question id and returns the real pending question', async () => {
    const db = fakeDb()
    const user = nextUser()
    await turn(db, user)
    const callsBefore = db.rpcCalls.length
    const stale = await turn(db, user, '00000000-0000-0000-0000-000000000000', 'Answer for an old question')
    expect(stale.res.status).toBe(200)
    expect(pendingOf(stale.body)).toMatchObject({ content: CORE_QUESTIONS[0] })
    expect(db.rpcCalls.length).toBe(callsBefore)
  })

  it('treats a duplicate (concurrent) answer as already saved and continues without duplicating', async () => {
    const db = fakeDb({ failNext: { interview_append_answer: '22023' } })
    const user = nextUser()
    const { body } = await turn(db, user)
    const res = await turn(db, user, pendingOf(body).id, 'An answer')
    expect(res.res.status).toBe(200)
    // The forced conflict means no answer was stored by this call, so the
    // question is still pending rather than duplicated.
    expect(db.messages.filter((m) => m.role === 'answer')).toHaveLength(0)
    expect(pendingOf(res.body)).toMatchObject({ role: 'question', content: CORE_QUESTIONS[0] })
  })

  it('rejects a blank answer with 400 and saves nothing', async () => {
    const db = fakeDb()
    const user = nextUser()
    const { body } = await turn(db, user)
    const res = await turn(db, user, pendingOf(body).id, '   ')
    expect(res.res.status).toBe(400)
    expect(db.messages.filter((m) => m.role === 'answer')).toHaveLength(0)
  })

  it('rejects answering a completed interview with 409', async () => {
    const db = fakeDb()
    const user = nextUser()
    let { body } = await turn(db, user)
    for (let core = 0; core < 6; core++) {
      ;({ body } = await turn(db, user, pendingOf(body).id, `Answer ${core + 1}`))
    }
    expect(body.status).toBe('completed')
    const late = await turn(db, user, 'msg-1', 'Too late')
    expect(late.res.status).toBe(409)
  })

  it('returns 404 when the hackathon is not available or the participant has not joined', async () => {
    const unavailable = await turn(fakeDb({ hackathonAvailable: false }), nextUser())
    expect(unavailable.res.status).toBe(404)
    const notJoined = await turn(fakeDb({ joined: false }), nextUser())
    expect(notJoined.res.status).toBe(404)
    expect(notJoined.body.message).toMatch(/Join this hackathon/)
  })

  it('maps a forbidden answer save to 404', async () => {
    const db = fakeDb({ failNext: { interview_append_answer: '42501' } })
    const user = nextUser()
    const { body } = await turn(db, user)
    const res = await turn(db, user, pendingOf(body).id, 'An answer')
    expect(res.res.status).toBe(404)
  })
})

describe('POST /api/interview/turn', () => {
  it('returns 401 when the session is missing', async () => {
    postState.session = { ok: false, status: 401, message: 'Your session has expired. Sign in and try again.' }
    const res = await POST(new Request('https://matchyo.test/api/interview/turn', { method: 'POST', body: '{}' }))
    expect(res.status).toBe(401)
  })

  it('returns 400 for malformed bodies and missing slugs', async () => {
    postState.session = { ok: true, client: fakeDb().client, userId: 'u-post-2' }
    const badJson = await POST(new Request('https://matchyo.test/api/interview/turn', { method: 'POST', body: 'not json' }))
    expect(badJson.status).toBe(400)
    const noSlug = await POST(new Request('https://matchyo.test/api/interview/turn', { method: 'POST', body: '{}' }))
    expect(noSlug.status).toBe(400)
  })

  it('returns 400 when an answer arrives without its question id', async () => {
    postState.session = { ok: true, client: fakeDb().client, userId: 'u-post-3' }
    const res = await POST(
      new Request('https://matchyo.test/api/interview/turn', {
        method: 'POST',
        body: JSON.stringify({ slug: 'demo-athon', answerText: 'An answer' }),
      }),
    )
    expect(res.status).toBe(400)
  })

  it('starts the interview through POST without any AI call', async () => {
    const db = fakeDb()
    postState.session = { ok: true, client: db.client, userId: 'u-post-4' }
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const res = await POST(
      new Request('https://matchyo.test/api/interview/turn', {
        method: 'POST',
        body: JSON.stringify({ slug: 'demo-athon' }),
      }),
    )
    expect(res.status).toBe(200)
    const body = await jsonBody<TurnBody>(res)
    expect(pendingOf(body)).toMatchObject({ content: CORE_QUESTIONS[0] })
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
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
    expect(lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toContainEqual({
      event: 'endpoint_exception',
      endpoint: 'interview/turn',
      errorName: 'TypeError',
    })
    const all = lines.join('\n')
    expect(all).not.toContain('demo-athon')
    expect(all).not.toContain('u-post-secret-id')
    warn.mockRestore()
  })
})
