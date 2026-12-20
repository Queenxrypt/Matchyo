import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CORE_QUESTIONS, EMPTY_PROFILE_FIELDS } from '../../src/interviews/logic'
import type { ExtractedProfile } from '../schemas'
import type { LlmClient } from '../fireworks'
import { jsonBody, makeFakeClient, rpcArgs, rpcNames, type RpcImpl, type TableResult, type TableSpec } from '../testSupport'
import { handleExtract } from '../../api/interview/extract'

type ExtractBody = {
  message?: string
  extractionFailed: boolean
  aiAvailable: boolean
  profile: { id: string; status?: string }
}

type LlmRequestShape = {
  system: string
  jsonSchema: { name: string }
  messages: Array<{ content: string }>
}

/**
 * Unit tests for the extraction endpoint's orchestration around the
 * token-guarded database extraction claim: concurrent requests, cooldown,
 * stale and expired tokens, success (including an empty result), failure with
 * retry, repeated requests after success, and manual-content protection.
 * The claim functions themselves (row locks, tokens, expiry) live in
 * migration 0006 and are enforced by the database.
 */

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
  status: 'completed',
  current_core_index: 5,
  follow_ups_used: 0,
  started_at: '2026-12-19T10:00:00Z',
  completed_at: '2026-12-19T11:00:00Z',
  extraction_completed_at: null,
  extraction_claimed_at: null,
  extraction_claim_expires_at: null,
  extraction_claim_token: null,
  extraction_attempts: 0,
  extraction_last_attempt_at: null,
  updated_at: '2026-12-19T11:00:00Z',
  ...overrides,
})

const profileRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'p1',
  membership_id: 'm1',
  interview_id: 'i1',
  status: 'draft',
  skills: ['TypeScript'],
  project_interests: ['dev tools'],
  experience_summary: 'Two years of building.',
  preferred_roles: ['frontend'],
  hackathon_goal: 'Ship Matchyo.',
  teammate_preferences: 'Direct communicators.',
  extracted_at: '2026-12-19T11:30:00Z',
  edited_at: null,
  confirmed_at: null,
  updated_at: '2026-12-19T11:30:00Z',
  ...overrides,
})

const blankDraft = () => profileRow({ ...EMPTY_PROFILE_FIELDS })

const extracted: ExtractedProfile = {
  skills: ['TypeScript', 'React'],
  project_interests: ['dev tools'],
  experience_summary: 'Two years of building.',
  preferred_roles: ['frontend'],
  hackathon_goal: 'Ship Matchyo.',
  teammate_preferences: 'Direct communicators.',
}

function tables(interview: TableResult | TableResult[], profileLoads: TableResult[]): Record<string, TableSpec> {
  return {
    hackathons: { row: hackathon },
    hackathon_memberships: { rows: [membership] },
    interviews: interview,
    // Transcript for the single completed interview.
    interview_messages: {
      rows: [
        { id: 'q1', interview_id: 'i1', sequence_number: 1, role: 'question', core_index: 0, follow_up_index: 0, content: CORE_QUESTIONS[0], created_at: '2026-12-19T10:00:00Z' },
        { id: 'a1', interview_id: 'i1', sequence_number: 2, role: 'answer', core_index: 0, follow_up_index: 0, content: 'I build interfaces.', created_at: '2026-12-19T10:01:00Z' },
      ],
    },
    participant_profiles: profileLoads,
  }
}

/** RPC replies keyed by function name; unlisted functions succeed with null. */
function rpcReplies(replies: Record<string, { data?: unknown; error?: unknown }>): RpcImpl {
  return async (fn) => replies[fn] ?? { data: null }
}

/** A successful claim reply with the given token. */
const claimed = (token: string) => ({ data: [{ claim_status: 'claimed', claim_token: token }] })

function fakeLlm(result: { ok: true; value: ExtractedProfile } | { ok: false; error: { kind: string } }) {
  const completeJson = vi.fn(async () => result)
  return { client: { completeJson } as unknown as LlmClient, completeJson }
}

let userCounter = 0
const nextUser = () => `u-extract-${++userCounter}`

beforeEach(() => {
  vi.clearAllMocks()
})

describe('handleExtract — preconditions', () => {
  it('returns 409 when there is no interview yet', async () => {
    const { client, rpc } = makeFakeClient(tables({ row: null }, []))
    const res = await handleExtract(client, nextUser(), null, { slug: 'demo-athon' })
    expect(res.status).toBe(409)
    expect((await jsonBody<ExtractBody>(res)).message).toMatch(/Complete the interview first/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns 409 when the interview is still in progress', async () => {
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow({ status: 'in_progress', completed_at: null }) }, []),
    )
    const res = await handleExtract(client, nextUser(), null, { slug: 'demo-athon' })
    expect(res.status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('maps a forbidden claim to 404', async () => {
    const { client } = makeFakeClient(
      tables({ row: interviewRow() }, []),
      rpcReplies({ extraction_claim: { error: { code: '42501' } } }),
    )
    const res = await handleExtract(client, nextUser(), fakeLlm({ ok: true, value: extracted }).client, {
      slug: 'demo-athon',
    })
    expect(res.status).toBe(404)
  })
})

describe('handleExtract — claim outcomes (no AI spend)', () => {
  it('returns 409 without calling Fireworks when extraction already succeeded', async () => {
    const llm = fakeLlm({ ok: true, value: extracted })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow({ extraction_completed_at: '2026-12-19T11:30:00Z' }) }, []),
      rpcReplies({ extraction_claim: { data: [{ claim_status: 'completed', claim_token: null }] } }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(409)
    expect((await jsonBody<ExtractBody>(res)).message).toMatch(/already exists/)
    expect(rpcNames(rpc)).toEqual(['extraction_claim'])
    expect(llm.completeJson).not.toHaveBeenCalled()
  })

  it('returns 429 without calling Fireworks when another request holds the claim (concurrent requests)', async () => {
    const llm = fakeLlm({ ok: true, value: extracted })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, []),
      rpcReplies({ extraction_claim: { data: [{ claim_status: 'in_progress', claim_token: null }] } }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(429)
    expect((await jsonBody<ExtractBody>(res)).message).toMatch(/already being generated/)
    expect(rpcNames(rpc)).toEqual(['extraction_claim'])
    expect(llm.completeJson).not.toHaveBeenCalled()
  })

  it('returns 429 without calling Fireworks during the cooldown after an attempt', async () => {
    const llm = fakeLlm({ ok: true, value: extracted })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, []),
      rpcReplies({ extraction_claim: { data: [{ claim_status: 'cooldown', claim_token: null }] } }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(429)
    expect((await jsonBody<ExtractBody>(res)).message).toMatch(/just attempted/)
    expect(rpcNames(rpc)).toEqual(['extraction_claim'])
    expect(llm.completeJson).not.toHaveBeenCalled()
  })
})

describe('handleExtract — success', () => {
  it('claims, extracts and completes through extraction_complete only, with the claim token', async () => {
    const llm = fakeLlm({ ok: true, value: extracted })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [{ row: profileRow() }]),
      rpcReplies({ extraction_claim: claimed('tok-1'), extraction_complete: { data: 'p1' } }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(200)

    expect(llm.completeJson).toHaveBeenCalledTimes(1)
    const calls = llm.completeJson.mock.calls as unknown as Array<[LlmRequestShape, unknown]>
    const [llmRequest] = calls[0]
    expect(llmRequest.jsonSchema.name).toBe('participant_profile')
    expect(llmRequest.system).toContain('Never invent')
    expect(llmRequest.messages[0].content).toContain('I build interfaces.')

    // Success is saved ONLY through extraction_complete (never upsert-then-complete).
    expect(rpcNames(rpc)).toEqual(['extraction_claim', 'extraction_complete'])
    expect(rpcArgs(rpc, 'extraction_complete')).toEqual({
      p_interview_id: 'i1',
      p_claim_token: 'tok-1',
      p_skills: extracted.skills,
      p_project_interests: extracted.project_interests,
      p_experience_summary: extracted.experience_summary,
      p_preferred_roles: extracted.preferred_roles,
      p_hackathon_goal: extracted.hackathon_goal,
      p_teammate_preferences: extracted.teammate_preferences,
    })
    const body = await jsonBody<ExtractBody>(res)
    expect(body.extractionFailed).toBe(false)
    expect(body.aiAvailable).toBe(true)
    expect(body.profile.id).toBe('p1')
  })

  it('records a successful EMPTY extraction as completed, and a repeated request is refused without Fireworks', async () => {
    // First call: the model legitimately extracted nothing.
    const llm1 = fakeLlm({ ok: true, value: { ...EMPTY_PROFILE_FIELDS } })
    const first = makeFakeClient(
      tables({ row: interviewRow() }, [{ row: blankDraft() }]),
      rpcReplies({ extraction_claim: claimed('tok-1'), extraction_complete: { data: 'p1' } }),
    )
    const res1 = await handleExtract(first.client, nextUser(), llm1.client, { slug: 'demo-athon' })
    expect(res1.status).toBe(200)
    expect(rpcArgs(first.rpc, 'extraction_complete')).toMatchObject({
      p_claim_token: 'tok-1',
      p_skills: [],
      p_project_interests: [],
      p_experience_summary: '',
      p_preferred_roles: [],
      p_hackathon_goal: '',
      p_teammate_preferences: '',
    })
    const body1 = await jsonBody<ExtractBody>(res1)
    expect(body1.extractionFailed).toBe(false)

    // Second call: the database reports the extraction as completed even
    // though the stored profile is empty. No second Fireworks request.
    const llm2 = fakeLlm({ ok: true, value: extracted })
    const second = makeFakeClient(
      tables({ row: interviewRow({ extraction_completed_at: '2026-12-19T11:30:00Z', extraction_attempts: 1 }) }, []),
      rpcReplies({ extraction_claim: { data: [{ claim_status: 'completed', claim_token: null }] } }),
    )
    const res2 = await handleExtract(second.client, nextUser(), llm2.client, { slug: 'demo-athon' })
    expect(res2.status).toBe(409)
    expect(llm2.completeJson).not.toHaveBeenCalled()
  })
})

describe('handleExtract — failure, fallback, retry and stale claims', () => {
  it('releases the claim with the token and stores a flagged blank manual draft when Fireworks fails', async () => {
    const llm = fakeLlm({ ok: false, error: { kind: 'schema_rejected' } })
    const { client, rpc } = makeFakeClient(
      // Profile loads: existing check (none), post-fallback reload (blank draft).
      tables({ row: interviewRow() }, [{ row: null }, { row: blankDraft() }]),
      rpcReplies({ extraction_claim: claimed('tok-1'), profile_upsert_draft: { data: 'p1' } }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['extraction_claim', 'extraction_fail', 'profile_upsert_draft'])
    expect(rpcArgs(rpc, 'extraction_fail')).toEqual({ p_interview_id: 'i1', p_claim_token: 'tok-1' })
    expect(rpcArgs(rpc, 'profile_upsert_draft')).toMatchObject({
      p_membership_id: 'm1',
      p_interview_id: 'i1',
      p_skills: [],
      p_project_interests: [],
      p_experience_summary: '',
      p_preferred_roles: [],
      p_hackathon_goal: '',
      p_teammate_preferences: '',
    })
    const body = await jsonBody<ExtractBody>(res)
    expect(body.extractionFailed).toBe(true)
    expect(body.aiAvailable).toBe(true)
  })

  it('preserves a retry path: after a failed attempt, a later claim succeeds with a fresh token and completes', async () => {
    // Attempt 1: provider fails.
    const llm1 = fakeLlm({ ok: false, error: { kind: 'network' } })
    const first = makeFakeClient(
      tables({ row: interviewRow() }, [{ row: null }, { row: blankDraft() }]),
      rpcReplies({ extraction_claim: claimed('tok-1'), profile_upsert_draft: { data: 'p1' } }),
    )
    const res1 = await handleExtract(first.client, nextUser(), llm1.client, { slug: 'demo-athon' })
    expect(res1.status).toBe(200)
    expect(rpcNames(first.rpc)).toContain('extraction_fail')

    // Attempt 2 (after the cooldown): a NEW claim with a NEW token succeeds
    // and marks extraction completed.
    const llm2 = fakeLlm({ ok: true, value: extracted })
    const second = makeFakeClient(
      tables({ row: interviewRow({ extraction_attempts: 2 }) }, [{ row: profileRow() }]),
      rpcReplies({ extraction_claim: claimed('tok-2'), extraction_complete: { data: 'p1' } }),
    )
    const res2 = await handleExtract(second.client, nextUser(), llm2.client, { slug: 'demo-athon' })
    expect(res2.status).toBe(200)
    expect(rpcArgs(second.rpc, 'extraction_complete')).toMatchObject({
      p_claim_token: 'tok-2',
    })
    const body2 = await jsonBody<ExtractBody>(res2)
    expect(body2.extractionFailed).toBe(false)
    expect(body2.aiAvailable).toBe(true)
  })

  it('never overwrites manual profile content when extraction fails', async () => {
    const llm = fakeLlm({ ok: false, error: { kind: 'timeout' } })
    const manual = profileRow({ skills: ['Hand-written skill'] })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [{ row: manual }]),
      rpcReplies({ extraction_claim: claimed('tok-1') }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['extraction_claim', 'extraction_fail'])
    const body = await jsonBody<ExtractBody>(res)
    expect(body.extractionFailed).toBe(true)
  })

  it('falls back to a flagged blank draft when no AI client is configured', async () => {
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [{ row: null }, { row: blankDraft() }]),
      rpcReplies({ extraction_claim: claimed('tok-1'), profile_upsert_draft: { data: 'p1' } }),
    )
    const res = await handleExtract(client, nextUser(), null, { slug: 'demo-athon' })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['extraction_claim', 'extraction_fail', 'profile_upsert_draft'])
    const body = await jsonBody<ExtractBody>(res)
    expect(body.extractionFailed).toBe(true)
    expect(body.aiAvailable).toBe(false)
  })

  it('returns 409 when a stale claim token cannot complete (a newer claim or expiry owns the row)', async () => {
    const llm = fakeLlm({ ok: true, value: extracted })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, []),
      rpcReplies({
        extraction_claim: claimed('tok-stale'),
        extraction_complete: { error: { code: '22023' } },
      }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(409)
    // The release attempt is token-guarded too: it presents our own token and
    // can only clear our own claim (a no-op when the row moved on).
    expect(rpcNames(rpc)).toEqual(['extraction_claim', 'extraction_complete', 'extraction_fail'])
    expect(rpcArgs(rpc, 'extraction_fail')).toEqual({ p_interview_id: 'i1', p_claim_token: 'tok-stale' })
  })

  it('a stale failure release is ignored and never blocks the newer claim: the fallback still succeeds', async () => {
    // The stale request's extraction_fail is rejected (token mismatch: a newer
    // claim owns the row). The endpoint ignores that and still gives this
    // participant their manual-entry fallback.
    const llm = fakeLlm({ ok: false, error: { kind: 'timeout' } })
    const { client, rpc } = makeFakeClient(
      tables({ row: interviewRow() }, [{ row: null }, { row: blankDraft() }]),
      rpcReplies({
        extraction_claim: claimed('tok-stale'),
        extraction_fail: { error: { code: '22023' } },
        profile_upsert_draft: { data: 'p1' },
      }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['extraction_claim', 'extraction_fail', 'profile_upsert_draft'])
    const body = await jsonBody<ExtractBody>(res)
    expect(body.extractionFailed).toBe(true)
  })
})

describe('handleExtract — failure diagnostics', () => {
  it('logs a content-free line when extraction fails, with the response contract unchanged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const llm = fakeLlm({
      ok: false,
      error: {
        kind: 'api',
        // fakeLlm's type is loose; the real adapter attaches these fields.
        ...({ status: 403, diagnostics: { model: 'm', attempt: 1, status: 403, providerErrorCode: 'PERMISSION_DENIED' } } as object),
      } as { kind: string },
    })
    const userId = nextUser()
    const { client } = makeFakeClient(
      tables({ row: interviewRow() }, [{ row: null }, { row: blankDraft() }]),
      rpcReplies({ extraction_claim: claimed('tok-1'), profile_upsert_draft: { data: 'p1' } }),
    )
    const res = await handleExtract(client, userId, llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(200)
    expect((await jsonBody<ExtractBody>(res)).extractionFailed).toBe(true)

    const lines = warn.mock.calls.map((call) => String(call[0]))
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0])).toEqual({
      event: 'fireworks_extraction_failed',
      endpoint: 'interview/extract',
      kind: 'api',
      status: 403,
      model: 'm',
      attempt: 1,
      providerErrorCode: 'PERMISSION_DENIED',
    })
    // No transcript, slug or user id in the log line.
    expect(lines[0]).not.toContain('I build interfaces.')
    expect(lines[0]).not.toContain('demo-athon')
    expect(lines[0]).not.toContain(userId)
    warn.mockRestore()
  })

  it('logs the database error code when completing the extraction fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const llm = fakeLlm({ ok: true, value: extracted })
    const { client } = makeFakeClient(
      tables({ row: interviewRow() }, []),
      rpcReplies({ extraction_claim: claimed('tok-1'), extraction_complete: { error: { code: '22023' } } }),
    )
    const res = await handleExtract(client, nextUser(), llm.client, { slug: 'demo-athon' })
    expect(res.status).toBe(409)
    const lines = warn.mock.calls.map((call) => String(call[0]))
    expect(lines.map((line) => JSON.parse(line))).toContainEqual({
      event: 'extraction_complete_failed',
      endpoint: 'interview/extract',
      rpcCode: '22023',
    })
    expect(lines.join('\n')).not.toContain('TypeScript')
    warn.mockRestore()
  })
})
