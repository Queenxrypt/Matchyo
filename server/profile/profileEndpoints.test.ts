import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_PROFILE_FIELDS } from '../../src/interviews/logic'
import { jsonBody, makeFakeClient, rpcArgs, rpcNames, type TableResult, type TableSpec } from '../testSupport'
import { handleProfileEdit } from '../../api/profile/edit'
import { handleProfileConfirm } from '../../api/profile/confirm'

type ProfileBody = {
  message?: string
  fieldErrors: Record<string, string | undefined>
  profile: { id?: string; status: string; skills?: string[] }
}

/**
 * Unit tests for the profile edit and confirm endpoints: field validation,
 * the draft/confirmed state transitions (edit reopens a confirmed profile to
 * draft; confirm requires at least one filled section), and safe error
 * mapping. The database functions re-enforce the same rules.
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

const filledFields = {
  skills: ['TypeScript', 'React'],
  project_interests: ['dev tools'],
  experience_summary: 'Three years of building.',
  preferred_roles: ['full-stack'],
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

let userCounter = 0
const nextUser = () => `u-profile-${++userCounter}`

beforeEach(() => {
  vi.clearAllMocks()
})

describe('handleProfileEdit', () => {
  it('rejects fields past the limits with 400 and per-field errors', async () => {
    const { client, rpc } = makeFakeClient(tables([{ row: profileRow() }]))
    const res = await handleProfileEdit(client, nextUser(), {
      slug: 'demo-athon',
      fields: {
        ...filledFields,
        skills: Array.from({ length: 11 }, (_, i) => `skill ${i}`),
        hackathon_goal: 'g'.repeat(2001),
      },
    })
    expect(res.status).toBe(400)
    const body = await jsonBody<ProfileBody>(res)
    expect(body.fieldErrors.skills).toMatch(/10 items or fewer/)
    expect(body.fieldErrors.hackathon_goal).toMatch(/2000 characters/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns 404 when there is no profile yet', async () => {
    const { client, rpc } = makeFakeClient(tables([{ row: null }]))
    const res = await handleProfileEdit(client, nextUser(), { slug: 'demo-athon', fields: filledFields })
    expect(res.status).toBe(404)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('normalizes fields, saves through profile_edit and returns the refreshed profile', async () => {
    const { client, rpc } = makeFakeClient(
      tables([{ row: profileRow() }, { row: profileRow({ skills: ['TypeScript', 'React'], experience_summary: 'Three years of building.', edited_at: '2026-12-19T12:00:00Z' }) }]),
      async (fn) => (fn === 'profile_edit' ? { data: null } : {}),
    )
    const res = await handleProfileEdit(client, nextUser(), {
      slug: 'demo-athon',
      fields: {
        ...filledFields,
        skills: ['  TypeScript ', '', 'React'],
        experience_summary: '  Three years of building.  ',
      },
    })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['profile_edit'])
    expect(rpcArgs(rpc, 'profile_edit')).toEqual({
      p_profile_id: 'p1',
      p_skills: ['TypeScript', 'React'],
      p_project_interests: ['dev tools'],
      p_experience_summary: 'Three years of building.',
      p_preferred_roles: ['full-stack'],
      p_hackathon_goal: 'Ship Matchyo.',
      p_teammate_preferences: 'Direct communicators.',
    })
    const body = await jsonBody<ProfileBody>(res)
    expect(body.profile.skills).toEqual(['TypeScript', 'React'])
  })

  it('allows editing a confirmed profile (reopening it as a draft)', async () => {
    const { client, rpc } = makeFakeClient(
      tables([
        { row: profileRow({ status: 'confirmed', confirmed_at: '2026-12-19T12:00:00Z' }) },
        { row: profileRow({ status: 'draft', confirmed_at: null }) },
      ]),
      async (fn) => (fn === 'profile_edit' ? { data: null } : {}),
    )
    const res = await handleProfileEdit(client, nextUser(), { slug: 'demo-athon', fields: filledFields })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['profile_edit'])
    expect((await jsonBody<ProfileBody>(res)).profile.status).toBe('draft')
  })

  it('maps a transition conflict to 409', async () => {
    const { client } = makeFakeClient(
      tables([{ row: profileRow() }]),
      async (fn) => (fn === 'profile_edit' ? { error: { code: '22023' } } : {}),
    )
    const res = await handleProfileEdit(client, nextUser(), { slug: 'demo-athon', fields: filledFields })
    expect(res.status).toBe(409)
  })
})

describe('handleProfileConfirm', () => {
  it('confirms a draft with at least one filled section', async () => {
    const { client, rpc } = makeFakeClient(
      tables([
        { row: profileRow({ skills: ['TypeScript'] }) },
        { row: profileRow({ status: 'confirmed', confirmed_at: '2026-12-19T12:00:00Z' }) },
      ]),
      async (fn) => (fn === 'profile_confirm' ? { data: null } : {}),
    )
    const res = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(res.status).toBe(200)
    expect(rpcArgs(rpc, 'profile_confirm')).toEqual({ p_profile_id: 'p1' })
    expect((await jsonBody<ProfileBody>(res)).profile.status).toBe('confirmed')
  })

  it('allows confirmation when only one section is filled', async () => {
    const { client, rpc } = makeFakeClient(
      tables([{ row: profileRow({ ...EMPTY_PROFILE_FIELDS, teammate_preferences: 'Direct communicators.' }) }, { row: profileRow({ status: 'confirmed' }) }]),
      async (fn) => (fn === 'profile_confirm' ? { data: null } : {}),
    )
    const res = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(res.status).toBe(200)
    expect(rpcNames(rpc)).toEqual(['profile_confirm'])
  })

  it('rejects a completely blank profile with 400 and does not call the database', async () => {
    const { client, rpc } = makeFakeClient(tables([{ row: profileRow(EMPTY_PROFILE_FIELDS) }]))
    const res = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(res.status).toBe(400)
    expect((await jsonBody<ProfileBody>(res)).message).toMatch(/at least one detail/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects an already confirmed profile with 409', async () => {
    const { client, rpc } = makeFakeClient(
      tables([{ row: profileRow({ status: 'confirmed', confirmed_at: '2026-12-19T12:00:00Z' }) }]),
    )
    const res = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(res.status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns 404 when there is no profile yet', async () => {
    const { client, rpc } = makeFakeClient(tables([{ row: null }]))
    const res = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(res.status).toBe(404)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('maps a transition conflict to 409', async () => {
    const { client } = makeFakeClient(
      tables([{ row: profileRow() }]),
      async (fn) => (fn === 'profile_confirm' ? { error: { code: '22023' } } : {}),
    )
    const res = await handleProfileConfirm(client, nextUser(), { slug: 'demo-athon' })
    expect(res.status).toBe(409)
  })
})
