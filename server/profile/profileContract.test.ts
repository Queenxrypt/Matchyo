import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeFakeClient, type TableResult, type TableSpec } from '../testSupport'
import { handleProfileConfirm } from '../../api/profile/confirm'
import { handleProfileEdit } from '../../api/profile/edit'

/**
 * Contract test: the Response produced by the real profile endpoint handlers
 * is fed into the real browser client functions, so a change on either side
 * of the { profile } response shape fails here. Only the network (fetch) and
 * the Supabase clients are faked.
 */

const browserSupabase = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok-1', user: { id: 'u1' } } } })),
  },
}))

vi.mock('../../src/lib/supabase', () => ({ getSupabase: () => browserSupabase }))

import { confirmMyProfile, saveProfileEdit } from '../../src/interviews/api'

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

const membership = { id: 'm1', user_id: 'u1', hackathon_id: 'h1', joined_at: '2026-12-19T10:00:00Z' }

const profileRow = (overrides: Record<string, unknown> = {}) => ({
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
  extracted_at: '2026-12-19T11:30:00Z',
  edited_at: null,
  confirmed_at: null,
  updated_at: '2026-12-19T11:30:00Z',
  ...overrides,
})

const fields = {
  skills: ['TypeScript'],
  project_interests: ['developer tools'],
  experience_summary: 'Two years of building.',
  preferred_roles: ['frontend'],
  hackathon_goal: 'Ship Matchyo.',
  teammate_preferences: 'Direct communicators.',
}

function tables(profileLoads: TableResult[]): Record<string, TableSpec> {
  return {
    hackathons: { row: hackathon },
    hackathon_memberships: { rows: [membership] },
    participant_profiles: profileLoads,
  }
}

const fetchMock = vi.fn()
let userCounter = 0
const nextUser = () => `u-contract-${++userCounter}`

beforeEach(() => {
  vi.clearAllMocks()
  globalThis.fetch = fetchMock as unknown as typeof fetch
})

describe('profile endpoint ↔ browser client contract', () => {
  it('saveProfileEdit returns the profile row produced by the real edit handler', async () => {
    const edited = profileRow({ hackathon_goal: 'Ship something real.', edited_at: '2026-12-19T12:00:00Z' })
    const { client } = makeFakeClient(
      tables([{ row: profileRow() }, { row: edited }]),
      async (fn) => (fn === 'profile_edit' ? { data: null } : {}),
    )
    const serverResponse = await handleProfileEdit(client, nextUser(), {
      slug: 'demo-athon',
      fields: { ...fields, hackathon_goal: 'Ship something real.' },
    })
    expect(serverResponse.status).toBe(200)
    fetchMock.mockResolvedValue(serverResponse)

    const result = await saveProfileEdit('demo-athon', { ...fields, hackathon_goal: 'Ship something real.' })
    expect(result).toEqual({ ok: true, data: edited })
  })

  it('confirmMyProfile returns the profile row produced by the real confirm handler', async () => {
    const confirmed = profileRow({ status: 'confirmed', confirmed_at: '2026-12-19T13:00:00Z' })
    const { client } = makeFakeClient(
      tables([{ row: profileRow() }, { row: confirmed }]),
      async (fn) => (fn === 'profile_confirm' ? { data: null } : {}),
    )
    const serverResponse = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(serverResponse.status).toBe(200)
    fetchMock.mockResolvedValue(serverResponse)

    const result = await confirmMyProfile('demo-athon')
    expect(result).toEqual({ ok: true, data: confirmed })
  })

  it('carries a real handler error message through the client unchanged', async () => {
    const { client } = makeFakeClient(tables([{ row: profileRow({ status: 'confirmed' }) }]))
    const serverResponse = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(serverResponse.status).toBe(409)
    fetchMock.mockResolvedValue(serverResponse)

    const result = await confirmMyProfile('demo-athon')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(409)
      expect(result.message).toMatch(/already confirmed/)
    }
  })
})
