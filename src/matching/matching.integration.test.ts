import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { readPublicEnv } from '../lib/env'

/**
 * Live tests for migration 0008 matching_candidates() (npm run test:integration).
 * Requires migrations 0001-0008 to be applied.
 *
 * These are the database-level checks of the matching rules: same-hackathon
 * isolation, confirmed-profile eligibility, exclusion of the caller, and
 * refusal of anonymous, non-member and cross-hackathon calls.
 *
 * IMPORTANT — the flow tests create confirmed profiles in a REAL published
 * listing, and confirmed profiles are visible to every other confirmed member
 * of that hackathon through matching. Against production that would show test
 * accounts to real participants as recommended teammates. The flow tests
 * therefore only run when MATCHYO_MATCHING_E2E=1 is set explicitly, and the
 * accounts they create must be deleted immediately afterwards:
 *   delete from auth.users where email like 'matchyo-e2e-m%';
 * Prefer running them against a non-production Supabase project.
 *
 * The access-rule tests below create no profile and run whenever the suite runs.
 */

const env = readPublicEnv()
if (!env.ok) throw new Error(`Supabase env missing: ${env.missing.join(', ')}`)
const { supabaseUrl, supabasePublishableKey } = env.env

// The src project has no Node types; read the opt-in flag without relying on them.
const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
const FLOW_ENABLED = nodeEnv?.MATCHYO_MATCHING_E2E === '1'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

function client(): SupabaseClient {
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storage: memoryStorage() },
  })
}

const stamp = Date.now()

async function newUser(tag: string): Promise<{ client: SupabaseClient; userId: string }> {
  const email = `matchyo-e2e-m${tag}-${stamp}@example.com`
  const password = `e2e-${crypto.randomUUID()}`
  const userClient = client()
  const { data, error } = await userClient.auth.signUp({ email, password })
  expect(error).toBeNull()
  console.info(`[integration] test account: ${email}`)
  return { client: userClient, userId: data.user!.id }
}

type PostgrestError = { code?: string | null; message?: string | null } | null

async function rpc<T>(c: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<{ data: T | null; error: PostgrestError }> {
  return (await c.rpc(fn as never, args as never)) as { data: T | null; error: PostgrestError }
}

type Listing = { id: string; slug: string; membership_closed: boolean; registration_deadline: string | null; ends_at: string | null }
type CandidateRow = Record<string, unknown> & { profile_id: string }

const EXPECTED_COLUMNS = [
  'confirmed_at',
  'display_name',
  'experience_summary',
  'hackathon_goal',
  'preferred_roles',
  'profile_id',
  'project_interests',
  'skills',
  'teammate_preferences',
]

describe('matching_candidates() (live)', () => {
  const anon = client()
  let joinable: Listing[] = []

  beforeAll(async () => {
    const { data, error } = await anon.from('hackathons').select('*').eq('status', 'published')
    expect(error).toBeNull()
    const now = Date.now()
    joinable = ((data as Listing[] | null) ?? []).filter(
      (h) =>
        !h.membership_closed &&
        (!h.registration_deadline || new Date(h.registration_deadline).getTime() > now) &&
        (!h.ends_at || new Date(h.ends_at).getTime() > now),
    )
  })

  /* ---------------------------------------------------------- access rules */

  it('refuses anonymous execution', async () => {
    const { data, error } = await rpc(anon, 'matching_candidates', { p_hackathon_id: crypto.randomUUID() })
    expect(data).toBeNull()
    expect(error).not.toBeNull()
    expect(error!.code).toBe('42501')
  })

  it('refuses a signed-in user for a hackathon they have not joined', async () => {
    const outsider = await newUser('0')
    const target = joinable[0]?.id ?? crypto.randomUUID()
    const { data, error } = await rpc(outsider.client, 'matching_candidates', { p_hackathon_id: target })
    expect(data).toBeNull()
    expect(error!.code).toBe('42501')
  })

  it('still refuses direct reads of other participants’ profiles', async () => {
    const reader = await newUser('r')
    const { data, error } = await reader.client.from('participant_profiles').select('*')
    expect(error).toBeNull()
    expect(data).toEqual([]) // owner-only RLS is unchanged
  })

  /* ------------------------------------------------------------ flow tests */

  function flowTest(name: string, fn: () => Promise<void>, timeout = 120_000) {
    it(name, async (ctx) => {
      if (!FLOW_ENABLED || joinable.length === 0) return ctx.skip()
      await fn()
    }, timeout)
  }

  async function join(c: SupabaseClient, userId: string, hackathonId: string): Promise<string> {
    const { error } = await c.from('hackathon_memberships').insert({ hackathon_id: hackathonId, user_id: userId })
    expect(error).toBeNull()
    const { data } = await c
      .from('hackathon_memberships')
      .select('id')
      .eq('user_id', userId)
      .eq('hackathon_id', hackathonId)
      .maybeSingle()
    return (data as { id: string }).id
  }

  /** Completes the six-question interview and stores a draft profile; optionally confirms it. Returns the profile id. */
  async function profileFor(c: SupabaseClient, membershipId: string, skill: string, confirm: boolean): Promise<string> {
    const { data: interviewId } = await rpc<string>(c, 'interview_start', {
      p_membership_id: membershipId,
      p_first_question: 'Core question 1',
    })
    for (let core = 0; core < 6; core++) {
      const { data: messages } = await c
        .from('interview_messages')
        .select('id, role')
        .eq('interview_id', interviewId!)
        .order('sequence_number', { ascending: true })
      const pending = (messages as Array<{ id: string }>).at(-1)!
      expect((await rpc(c, 'interview_append_answer', { p_interview_id: interviewId, p_question_message_id: pending.id, p_content: `Answer ${core + 1}` })).error).toBeNull()
      if (core < 5) {
        expect((await rpc(c, 'interview_append_question', { p_interview_id: interviewId, p_core_index: core + 1, p_follow_up_index: 0, p_content: `Core question ${core + 2}` })).error).toBeNull()
      }
    }
    expect((await rpc(c, 'interview_complete', { p_interview_id: interviewId })).error).toBeNull()
    const { data: profileId, error } = await rpc<string>(c, 'profile_upsert_draft', {
      p_membership_id: membershipId,
      p_interview_id: interviewId,
      p_skills: [skill],
      p_project_interests: [],
      p_experience_summary: '[integration test profile]',
      p_preferred_roles: [],
      p_hackathon_goal: '',
      p_teammate_preferences: '',
    })
    expect(error).toBeNull()
    if (confirm) expect((await rpc(c, 'profile_confirm', { p_profile_id: profileId })).error).toBeNull()
    return profileId!
  }

  flowTest('returns other confirmed members only, never the caller or drafts, with matching fields only', async () => {
    const h = joinable[0].id
    const a = await newUser('a')
    const b = await newUser('b')
    const c = await newUser('c')
    const d = await newUser('d')
    const aProfile = await profileFor(a.client, await join(a.client, a.userId, h), 'E2E skill A', true)
    const bProfile = await profileFor(b.client, await join(b.client, b.userId, h), 'E2E skill B', true)
    const cProfile = await profileFor(c.client, await join(c.client, c.userId, h), 'E2E skill C', false)
    await join(d.client, d.userId, h) // member without a profile

    const { data, error } = await rpc<CandidateRow[]>(a.client, 'matching_candidates', { p_hackathon_id: h })
    expect(error).toBeNull()
    const ids = (data ?? []).map((row) => row.profile_id)
    expect(ids).toContain(bProfile)
    expect(ids).not.toContain(aProfile) // never the caller
    expect(ids).not.toContain(cProfile) // never a draft
    for (const row of data ?? []) expect(Object.keys(row).sort()).toEqual(EXPECTED_COLUMNS)

    // Draft-only and profile-less members cannot open matching.
    expect((await rpc(c.client, 'matching_candidates', { p_hackathon_id: h })).error!.code).toBe('22023')
    expect((await rpc(d.client, 'matching_candidates', { p_hackathon_id: h })).error!.code).toBe('22023')

    // Editing a confirmed profile returns it to draft and removes it from matching.
    expect((await rpc(b.client, 'profile_edit', {
      p_profile_id: bProfile,
      p_skills: ['E2E skill B2'],
      p_project_interests: [],
      p_experience_summary: '[integration test profile]',
      p_preferred_roles: [],
      p_hackathon_goal: '',
      p_teammate_preferences: '',
    })).error).toBeNull()
    const after = await rpc<CandidateRow[]>(a.client, 'matching_candidates', { p_hackathon_id: h })
    expect((after.data ?? []).map((row) => row.profile_id)).not.toContain(bProfile)
  })

  flowTest('keeps each hackathon separate for a member of several, and refuses cross-hackathon calls', async () => {
    const [h1, h2] = joinable
    const a = await newUser('x')
    const b = await newUser('y')
    await profileFor(a.client, await join(a.client, a.userId, h1.id), 'E2E skill X', true)
    const bProfile = await profileFor(b.client, await join(b.client, b.userId, h1.id), 'E2E skill Y', true)

    if (!h2) {
      // Only one joinable listing: a cross-hackathon call with an id A has not joined is refused.
      expect((await rpc(a.client, 'matching_candidates', { p_hackathon_id: crypto.randomUUID() })).error!.code).toBe('42501')
      return
    }
    // A joins the second hackathon too; B does not.
    await profileFor(a.client, await join(a.client, a.userId, h2.id), 'E2E skill X2', true)
    const first = await rpc<CandidateRow[]>(a.client, 'matching_candidates', { p_hackathon_id: h1.id })
    const second = await rpc<CandidateRow[]>(a.client, 'matching_candidates', { p_hackathon_id: h2.id })
    expect((first.data ?? []).map((r) => r.profile_id)).toContain(bProfile)
    expect((second.data ?? []).map((r) => r.profile_id)).not.toContain(bProfile)
    // B is not a member of h2: refused.
    expect((await rpc(b.client, 'matching_candidates', { p_hackathon_id: h2.id })).error!.code).toBe('42501')
  })
})
