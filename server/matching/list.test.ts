import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MatchesResponse } from '../../src/matching/types'
import type { UserClient } from '../session'
import { jsonBody } from '../testSupport'
import { handleMatches, POST } from '../../api/matching/list'

/**
 * Endpoint tests for POST /api/matching/list.
 *
 * A small in-memory "world" stands in for Supabase: table reads honour .eq()
 * filters and owner-only RLS, and matching_candidates() reproduces the
 * migration 0008 rules (published hackathon, caller is a member with a
 * confirmed profile, other confirmed members of the same hackathon only).
 * The SQL function itself is exercised by the live integration suite; these
 * tests pin the server's wiring and its own defence-in-depth checks.
 */

const postState = vi.hoisted(() => ({ session: { ok: true, client: null as unknown, userId: 'u1' } as unknown }))
vi.mock('../session', () => ({ userClientFromRequest: vi.fn(() => postState.session) }))

type Row = Record<string, unknown>

const HACKATHONS: Row[] = [
  { id: 'h1', slug: 'alpha-athon', name: 'Alpha Athon', status: 'published' },
  { id: 'h2', slug: 'beta-athon', name: 'Beta Athon', status: 'published' },
  { id: 'h3', slug: 'draft-athon', name: 'Draft Athon', status: 'draft' },
]

const MEMBERSHIPS: Row[] = [
  { id: 'm1', user_id: 'u1', hackathon_id: 'h1' }, // viewer, confirmed in h1
  { id: 'm1b', user_id: 'u1', hackathon_id: 'h2' }, // viewer, confirmed in h2
  { id: 'm2', user_id: 'u2', hackathon_id: 'h1' }, // confirmed
  { id: 'm3', user_id: 'u3', hackathon_id: 'h1' }, // draft only
  { id: 'm4', user_id: 'u4', hackathon_id: 'h2' }, // confirmed, other hackathon
  { id: 'm6', user_id: 'u6', hackathon_id: 'h1' }, // no profile yet
  { id: 'm7', user_id: 'u7', hackathon_id: 'h3' }, // member of a draft hackathon
]

const profile = (id: string, membershipId: string, status: 'draft' | 'confirmed', fields: Partial<Row> = {}): Row => ({
  id,
  membership_id: membershipId,
  interview_id: `i-${id}`,
  status,
  skills: [],
  project_interests: [],
  experience_summary: '',
  preferred_roles: [],
  hackathon_goal: '',
  teammate_preferences: '',
  ...fields,
})

const PROFILES: Row[] = [
  profile('p1', 'm1', 'confirmed', { skills: ['React'], preferred_roles: ['Frontend development'] }),
  profile('p1b', 'm1b', 'confirmed', { skills: ['Go'] }),
  profile('p2', 'm2', 'confirmed', { skills: ['Python', 'React'], preferred_roles: ['Backend development'] }),
  profile('p3', 'm3', 'draft', { skills: ['Secret draft skill'] }),
  profile('p4', 'm4', 'confirmed', { skills: ['Solidity'] }),
  profile('p7', 'm7', 'confirmed', { skills: ['Rust'] }),
]

const DISPLAY_NAMES: Record<string, string | null> = { u2: 'Ada', u4: 'Grace', u7: null }

type RpcOverride = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> | null

/** A user-scoped client for `userId`, with RLS and matching_candidates() simulated. */
function worldClient(userId: string, override?: RpcOverride) {
  const ownMembershipIds = () => MEMBERSHIPS.filter((m) => m.user_id === userId).map((m) => m.id)

  const visible = (table: string): Row[] => {
    switch (table) {
      case 'hackathons':
        return HACKATHONS.filter((h) => h.status === 'published') // RLS: published only (non-admin)
      case 'hackathon_memberships':
        return MEMBERSHIPS.filter((m) => m.user_id === userId) // RLS: own rows only
      case 'participant_profiles':
        return PROFILES.filter((p) => ownMembershipIds().includes(p.membership_id as string)) // RLS: own only
      default:
        return []
    }
  }

  const from = (table: string) => {
    const filters: Array<[string, unknown]> = []
    const result = () => visible(table).filter((row) => filters.every(([k, v]) => row[k] === v))
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.order = () => chain
    chain.eq = (column: string, value: unknown) => {
      filters.push([column, value])
      return chain
    }
    chain.maybeSingle = () => Promise.resolve({ data: result()[0] ?? null, error: null })
    chain.then = (onFulfilled?: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) =>
      Promise.resolve({ data: result(), error: null }).then(onFulfilled, onRejected)
    return chain
  }

  const fail = (code: string) => ({ data: null, error: { code, message: 'rejected' } })

  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    const overridden = override?.(fn, args)
    if (overridden) return overridden
    if (fn !== 'matching_candidates') return fail('42883')
    const hackathonId = args.p_hackathon_id
    if (!HACKATHONS.some((h) => h.id === hackathonId && h.status === 'published')) return fail('42501')
    const mine = MEMBERSHIPS.find((m) => m.hackathon_id === hackathonId && m.user_id === userId)
    if (!mine) return fail('42501')
    if (!PROFILES.some((p) => p.membership_id === mine.id && p.status === 'confirmed')) return fail('22023')
    const rows = PROFILES.filter((p) => {
      const m = MEMBERSHIPS.find((x) => x.id === p.membership_id)!
      return m.hackathon_id === hackathonId && m.user_id !== userId && p.status === 'confirmed'
    }).map((p) => {
      const m = MEMBERSHIPS.find((x) => x.id === p.membership_id)!
      return {
        profile_id: p.id,
        display_name: DISPLAY_NAMES[m.user_id as string] ?? null,
        skills: p.skills,
        project_interests: p.project_interests,
        experience_summary: p.experience_summary,
        preferred_roles: p.preferred_roles,
        hackathon_goal: p.hackathon_goal,
        teammate_preferences: p.teammate_preferences,
        confirmed_at: '2026-12-20T10:00:00Z',
      }
    })
    return { data: rows, error: null }
  })

  return { client: { from, rpc } as unknown as UserClient, rpc }
}

async function matchesFor(userId: string, slug: string, override?: RpcOverride) {
  const world = worldClient(userId, override)
  const res = await handleMatches(world.client, userId, { slug })
  return { res, body: (await jsonBody<MatchesResponse & { message?: string }>(res)), rpc: world.rpc }
}

const ids = (body: MatchesResponse) => (body.state === 'ready' ? body.matches.map((m) => m.candidate.profileId) : null)

beforeEach(() => {
  vi.restoreAllMocks()
  postState.session = { ok: true, client: null, userId: 'u1' }
})

describe('eligibility and isolation', () => {
  it('returns only other confirmed members of the same hackathon', async () => {
    const { res, body, rpc } = await matchesFor('u1', 'alpha-athon')
    expect(res.status).toBe(200)
    expect(body.state).toBe('ready')
    // p1 (self) excluded, p3 (draft) excluded, p4 (other hackathon) excluded.
    expect(ids(body)).toEqual(['p2'])
    // The function is called with the id of the slug's hackathon, resolved server-side.
    expect(rpc).toHaveBeenCalledWith('matching_candidates', { p_hackathon_id: 'h1' })
    if (body.state === 'ready') {
      expect(body.hackathon).toEqual({ slug: 'alpha-athon', name: 'Alpha Athon' })
      expect(body.matches[0].candidate.displayName).toBe('Ada')
    }
  })

  it('gives a member of several hackathons separate results per event', async () => {
    const alpha = await matchesFor('u1', 'alpha-athon')
    const beta = await matchesFor('u1', 'beta-athon')
    expect(ids(alpha.body)).toEqual(['p2'])
    expect(ids(beta.body)).toEqual(['p4'])
    expect(beta.rpc).toHaveBeenCalledWith('matching_candidates', { p_hackathon_id: 'h2' })
  })

  it('never returns draft profiles or their content', async () => {
    const { body } = await matchesFor('u2', 'alpha-athon')
    expect(ids(body)).toEqual(['p1'])
    expect(JSON.stringify(body)).not.toContain('Secret draft skill')
  })

  it('returns no account identifiers, membership ids or private fields', async () => {
    const { body } = await matchesFor('u1', 'alpha-athon')
    const text = JSON.stringify(body)
    for (const secret of ['u2', 'm2', 'user_id', 'membership_id', 'interview_id', 'email', 'confirmed_at']) {
      expect(text).not.toContain(secret)
    }
  })

  it('never exposes the internal scoring dimensions in the response', async () => {
    const { res, body } = await matchesFor('u1', 'alpha-athon')
    expect(res.status).toBe(200)
    expect(body.state).toBe('ready')
    const text = JSON.stringify(body)
    for (const internal of [
      'dimensions',
      'maxPoints',
      'points',
      'weight',
      'Skill complementarity',
      'Shared project interests',
      'Project goal alignment',
      'Role compatibility',
      'Experience compatibility',
      'Teammate preferences',
    ]) {
      expect(text).not.toContain(internal)
    }
    if (body.state === 'ready') {
      // Participants get only the overall score, match category, reasons and relevant skills.
      const match = body.matches[0]
      expect(Object.keys(match).sort()).toEqual(['candidate', 'reasons', 'relevantSkills', 'score', 'tier'])
      expect(typeof match.score).toBe('number')
      expect(['strong', 'good', 'possible']).toContain(match.tier)
      expect(Array.isArray(match.reasons)).toBe(true)
      expect(Array.isArray(match.relevantSkills)).toBe(true)
    }
  })

  it('ignores any hackathon id in the request body: only the slug decides the event', async () => {
    const world = worldClient('u1')
    postState.session = { ok: true, client: world.client, userId: 'u1' }
    const res = await POST(
      new Request('https://matchyo.test/api/matching/list', {
        method: 'POST',
        body: JSON.stringify({ slug: 'alpha-athon', hackathonId: 'h2', p_hackathon_id: 'h2' }),
      }),
    )
    const body = await jsonBody<MatchesResponse>(res)
    expect(ids(body)).toEqual(['p2'])
    expect(world.rpc).toHaveBeenCalledWith('matching_candidates', { p_hackathon_id: 'h1' })
  })
})

describe('profile and membership requirements', () => {
  it('asks a member with a draft profile to confirm it first, without querying candidates', async () => {
    const { res, body, rpc } = await matchesFor('u3', 'alpha-athon')
    expect(res.status).toBe(200)
    expect(body).toEqual({
      state: 'profile_required',
      hackathon: { slug: 'alpha-athon', name: 'Alpha Athon' },
      profileStatus: 'draft',
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('asks a member with no profile to complete their interview', async () => {
    const { body, rpc } = await matchesFor('u6', 'alpha-athon')
    expect(body).toMatchObject({ state: 'profile_required', profileStatus: 'missing' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses a non-member (cross-hackathon attempt) with 404 and no candidate query', async () => {
    // u4 belongs to beta-athon only.
    const { res, body, rpc } = await matchesFor('u4', 'alpha-athon')
    expect(res.status).toBe(404)
    expect(body.message).toMatch(/Join this hackathon/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('treats an unpublished hackathon as unavailable, even for its members', async () => {
    const { res, rpc } = await matchesFor('u7', 'draft-athon')
    expect(res.status).toBe(404)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown hackathon', async () => {
    const { res } = await matchesFor('u1', 'no-such-athon')
    expect(res.status).toBe(404)
  })
})

describe('database refusals and defence in depth', () => {
  it('maps a database membership refusal (42501) to "matching unavailable"', async () => {
    const { res, body } = await matchesFor('u1', 'alpha-athon', () =>
      Promise.resolve({ data: null, error: { code: '42501' } }),
    )
    expect(res.status).toBe(404)
    expect(body.message).toBe('Matching isn’t available for this hackathon.')
  })

  it('maps a database "profile not confirmed" refusal (22023) to profile_required', async () => {
    const { res, body } = await matchesFor('u1', 'alpha-athon', () =>
      Promise.resolve({ data: null, error: { code: '22023' } }),
    )
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ state: 'profile_required', profileStatus: 'draft' })
  })

  it('returns a generic 500 with a content-free log line for other database errors', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { res } = await matchesFor('u1', 'alpha-athon', () =>
      Promise.resolve({ data: null, error: { code: 'XX000' } }),
    )
    expect(res.status).toBe(500)
    const lines = warn.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>)
    expect(lines).toContainEqual({ event: 'matching_candidates_failed', endpoint: 'matching/list', rpcCode: 'XX000' })
    expect(JSON.stringify(lines)).not.toContain('alpha-athon')
  })

  it('drops the viewer’s own profile, malformed rows and unexpected fields even if the database returned them', async () => {
    const good = {
      profile_id: 'p2',
      display_name: 'Ada',
      skills: ['Python'],
      project_interests: [],
      experience_summary: '',
      preferred_roles: [],
      hackathon_goal: '',
      teammate_preferences: '',
      confirmed_at: null,
      email: 'ada@example.com',
      user_id: 'u2',
    }
    const { body } = await matchesFor('u1', 'alpha-athon', () =>
      Promise.resolve({
        data: [
          { ...good, profile_id: 'p1' }, // the viewer's own profile
          { ...good, profile_id: 'bad', skills: 'not-an-array' }, // malformed
          good,
        ],
        error: null,
      }),
    )
    expect(ids(body)).toEqual(['p2'])
    const text = JSON.stringify(body)
    expect(text).not.toContain('ada@example.com')
    expect(text).not.toContain('"user_id"')
  })
})

describe('empty results', () => {
  it('returns ready with no matches when nobody else has confirmed', async () => {
    const lonely = await matchesFor('u1', 'alpha-athon', (fn) =>
      fn === 'matching_candidates' ? Promise.resolve({ data: [], error: null }) : null,
    )
    expect(lonely.res.status).toBe(200)
    expect(lonely.body).toEqual({
      state: 'ready',
      hackathon: { slug: 'alpha-athon', name: 'Alpha Athon' },
      matches: [],
    })
  })
})

describe('POST /api/matching/list', () => {
  it('returns 401 without a valid session', async () => {
    postState.session = { ok: false, status: 401, message: 'Your session has expired. Sign in and try again.' }
    const res = await POST(new Request('https://matchyo.test/api/matching/list', { method: 'POST', body: '{}' }))
    expect(res.status).toBe(401)
  })

  it('returns 400 for a malformed body or slug', async () => {
    postState.session = { ok: true, client: worldClient('u1').client, userId: 'u1' }
    const bad = await POST(new Request('https://matchyo.test/api/matching/list', { method: 'POST', body: 'nope' }))
    expect(bad.status).toBe(400)
    const slug = await POST(
      new Request('https://matchyo.test/api/matching/list', {
        method: 'POST',
        body: JSON.stringify({ slug: '../etc/passwd' }),
      }),
    )
    expect(slug.status).toBe(400)
  })

  it('makes no AI or network call', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    postState.session = { ok: true, client: worldClient('u1').client, userId: 'u1' }
    const res = await POST(
      new Request('https://matchyo.test/api/matching/list', {
        method: 'POST',
        body: JSON.stringify({ slug: 'alpha-athon' }),
      }),
    )
    expect(res.status).toBe(200)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('logs an unexpected exception with the error class only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    postState.session = { ok: true, client: null, userId: 'u-secret' }
    const res = await POST(
      new Request('https://matchyo.test/api/matching/list', {
        method: 'POST',
        body: JSON.stringify({ slug: 'alpha-athon' }),
      }),
    )
    expect(res.status).toBe(500)
    const lines = warn.mock.calls.map((call) => String(call[0]))
    expect(lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toContainEqual({
      event: 'endpoint_exception',
      endpoint: 'matching/list',
      errorName: 'TypeError',
    })
    expect(lines.join('\n')).not.toMatch(/alpha-athon|u-secret/)
  })
})
