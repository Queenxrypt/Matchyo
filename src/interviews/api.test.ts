import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Hackathon } from '../hackathons/types'

/**
 * Unit tests for the browser-side interview API: authenticated calls to the
 * four server endpoints (never Fireworks directly), safe error mapping, and
 * RLS reads of the participant's own state.
 */

const fake = vi.hoisted(() => ({
  auth: { getSession: vi.fn() },
  from: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ getSupabase: () => fake }))
vi.mock('../hackathons/api', () => ({ getHackathonBySlug: vi.fn() }))

import { getHackathonBySlug } from '../hackathons/api'
import {
  confirmMyProfile,
  extractProfile,
  interviewTurn,
  loadMyInterviewState,
  saveProfileEdit,
} from './api'

const mockGetHackathon = vi.mocked(getHackathonBySlug)

const fetchMock = vi.fn()

const hackathon: Hackathon = {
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

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const chainFrom = (results: Record<string, unknown>) => {
  fake.from.mockImplementation((table: string) => {
    const terminal = () => Promise.resolve(results[table] ?? { data: [], error: null })
    const chain: Record<string, unknown> = {}
    chain.select = vi.fn(() => chain)
    chain.eq = vi.fn(() => chain)
    chain.order = vi.fn(() => chain)
    chain.maybeSingle = vi.fn(() => terminal())
    chain.then = (
      onFulfilled?: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => terminal().then(onFulfilled, onRejected)
    return chain
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  globalThis.fetch = fetchMock as unknown as typeof fetch
  fake.auth.getSession.mockResolvedValue({
    data: { session: { access_token: 'tok-1', user: { id: 'u1' } } },
  })
  mockGetHackathon.mockResolvedValue(hackathon)
})

describe('endpoint calls', () => {
  it('sends the session token and body to the turn endpoint', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        status: 'in_progress',
        currentCoreIndex: 0,
        followUpsUsed: 0,
        coreQuestionCount: 6,
        requiresRetry: false,
        followUpsAvailable: true,
        messages: [],
      }),
    )
    const result = await interviewTurn('demo-athon', 'q1', 'I build things.')
    expect(result.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/interview/turn',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer tok-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slug: 'demo-athon',
          questionMessageId: 'q1',
          answerText: 'I build things.',
        }),
      }),
    )
  })

  it('passes endpoint error messages through', async () => {
    fetchMock.mockResolvedValue(jsonResponse(409, { message: 'Not right now.' }))
    const result = await extractProfile('demo-athon')
    expect(result).toEqual({ ok: false, status: 409, message: 'Not right now.' })
  })

  it('falls back to a generic message when the error body is unreadable', async () => {
    fetchMock.mockResolvedValue(new Response('gateway said no', { status: 500 }))
    const result = await confirmMyProfile('demo-athon')
    expect(result).toEqual({ ok: false, status: 500, message: 'Something went wrong. Please try again.' })
  })

  it('reports an unreachable server', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    const result = await saveProfileEdit('demo-athon', {
      skills: [],
      project_interests: [],
      experience_summary: '',
      preferred_roles: [],
      hackathon_goal: '',
      teammate_preferences: '',
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(0)
      expect(result.message).toMatch(/Couldn’t reach the server/)
    }
  })

  it('requires a signed-in session before calling the server', async () => {
    fake.auth.getSession.mockResolvedValue({ data: { session: null } })
    const result = await interviewTurn('demo-athon', null, null)
    expect(result).toEqual({
      ok: false,
      status: 401,
      message: 'Your session has expired. Sign in and try again.',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns a result instead of throwing when the session lookup fails', async () => {
    // A throwing callApi would strand busy flags in the pages; it must
    // resolve with a safe error no matter what fails.
    fake.auth.getSession.mockRejectedValue(new TypeError('fetch failed'))
    const result = await interviewTurn('demo-athon', null, null)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(0)
      expect(result.message).toMatch(/Couldn’t reach the server/)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('profile endpoint response shape', () => {
  // The edit and confirm endpoints respond with { profile: <row> }
  // (api/profile/edit.ts and api/profile/confirm.ts); the client must unwrap it.
  const profileRow = {
    id: 'p1',
    membership_id: 'm1',
    interview_id: 'i1',
    status: 'draft',
    skills: ['TypeScript'],
    project_interests: ['developer tools'],
    experience_summary: 'Two years of building.',
    preferred_roles: ['frontend'],
    hackathon_goal: 'Ship Matchyo.',
    teammate_preferences: 'Direct communicators.',
    extracted_at: '2026-12-18T12:30:00Z',
    edited_at: '2026-12-18T13:00:00Z',
    confirmed_at: null,
    updated_at: '2026-12-18T13:00:00Z',
  }
  const fields = {
    skills: ['TypeScript'],
    project_interests: ['developer tools'],
    experience_summary: 'Two years of building.',
    preferred_roles: ['frontend'],
    hackathon_goal: 'Ship Matchyo.',
    teammate_preferences: 'Direct communicators.',
  }

  it('saveProfileEdit unwraps { profile } into the profile row', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { profile: profileRow }))
    const result = await saveProfileEdit('demo-athon', fields)
    expect(result).toEqual({ ok: true, data: profileRow })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/profile/edit',
      expect.objectContaining({ body: JSON.stringify({ slug: 'demo-athon', fields }) }),
    )
  })

  it('confirmMyProfile unwraps { profile } into the profile row', async () => {
    const confirmed = { ...profileRow, status: 'confirmed', confirmed_at: '2026-12-18T14:00:00Z' }
    fetchMock.mockResolvedValue(jsonResponse(200, { profile: confirmed }))
    const result = await confirmMyProfile('demo-athon')
    expect(result).toEqual({ ok: true, data: confirmed })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/profile/confirm',
      expect.objectContaining({ body: JSON.stringify({ slug: 'demo-athon' }) }),
    )
  })

  it('reports a malformed success body as an error instead of a broken profile', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, profileRow))
    await expect(saveProfileEdit('demo-athon', fields)).resolves.toEqual({
      ok: false,
      status: 500,
      message: 'Something went wrong. Please try again.',
    })
    fetchMock.mockResolvedValue(jsonResponse(200, {}))
    await expect(confirmMyProfile('demo-athon')).resolves.toEqual({
      ok: false,
      status: 500,
      message: 'Something went wrong. Please try again.',
    })
  })

  it('passes endpoint errors through unchanged', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, { message: 'Add at least one detail before confirming your profile.' }),
    )
    await expect(confirmMyProfile('demo-athon')).resolves.toEqual({
      ok: false,
      status: 400,
      message: 'Add at least one detail before confirming your profile.',
    })
  })
})

describe('loadMyInterviewState', () => {
  it('loads the participant’s own interview state and matches the membership to the slug', async () => {
    chainFrom({
      hackathon_memberships: {
        data: [
          { id: 'other', user_id: 'u1', hackathon_id: 'h2', joined_at: '2026-12-01T00:00:00Z' },
          { id: 'm1', user_id: 'u1', hackathon_id: 'h1', joined_at: '2026-12-18T10:00:00Z' },
        ],
        error: null,
      },
      interviews: {
        data: {
          id: 'i1',
          membership_id: 'm1',
          status: 'completed',
          current_core_index: 5,
          follow_ups_used: 0,
          started_at: '2026-12-18T10:00:00Z',
          completed_at: '2026-12-18T12:00:00Z',
          extraction_completed_at: '2026-12-18T12:30:00Z',
          extraction_claimed_at: null,
          extraction_claim_expires_at: null,
          extraction_claim_token: null,
          extraction_attempts: 1,
          extraction_last_attempt_at: '2026-12-18T12:30:00Z',
          updated_at: '2026-12-18T12:30:00Z',
        },
        error: null,
      },
      interview_messages: { data: [], error: null },
      participant_profiles: { data: null, error: null },
    })
    const result = await loadMyInterviewState('demo-athon')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.state.membershipId).toBe('m1')
      expect(result.state.interview?.status).toBe('completed')
      expect(result.state.hackathon.slug).toBe('demo-athon')
      expect(result.state.profile).toBeNull()
    }
  })

  it('reports an unavailable hackathon', async () => {
    mockGetHackathon.mockResolvedValue(null)
    const result = await loadMyInterviewState('missing')
    expect(result).toMatchObject({ ok: false, status: 404 })
    if (!result.ok) expect(result.message).toMatch(/isn’t available/)
  })

  it('reports a hackathon the user has not joined', async () => {
    chainFrom({ hackathon_memberships: { data: [], error: null } })
    const result = await loadMyInterviewState('demo-athon')
    expect(result).toMatchObject({ ok: false, status: 404 })
    if (!result.ok) expect(result.message).toMatch(/Join this hackathon/)
  })
})
