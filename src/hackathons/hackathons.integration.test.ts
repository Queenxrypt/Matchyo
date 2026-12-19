import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { readPublicEnv } from '../lib/env'
import { hackathonErrorMessage } from './errors'

/**
 * Live tests for hackathon discovery and membership access rules
 * (npm run test:integration). Requires migrations 0001-0004 to be applied.
 *
 * Isolation strategy: these tests never create persistent rows. Every write
 * attempt is expected to be refused by Row Level Security, so no test
 * membership or hackathon is left in the project and no policy is loosened to
 * make cleanup possible. The only record created is the clearly labelled
 * test account (matchyo-e2e-<timestamp>@example.com), which the report lists
 * for removal.
 *
 * A successful join is therefore covered by the mocked route tests only: under
 * the approved policies a client cannot delete a membership, so a live join
 * could not be cleaned up afterwards.
 */

const env = readPublicEnv()
if (!env.ok) throw new Error(`Supabase env missing: ${env.missing.join(', ')}`)
const { supabaseUrl, supabasePublishableKey } = env.env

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

const email = `matchyo-e2e-${Date.now()}@example.com`
const password = `e2e-${crypto.randomUUID()}`

type Listing = { id: string; name: string; status: string; membership_closed: boolean; registration_deadline: string | null; ends_at: string | null }

describe('Hackathon discovery and membership access rules (live)', () => {
  const anon = client()
  const userClient = client()
  let userId = ''
  let joinable: Listing | null = null

  beforeAll(async () => {
    console.info(`[integration] test account: ${email}`)
    const { data, error } = await userClient.auth.signUp({ email, password })
    expect(error).toBeNull()
    userId = data.user!.id
  })

  it('lets anonymous visitors read published listings', async () => {
    const { data, error } = await anon.from('hackathons').select('*').eq('status', 'published')
    expect(error).toBeNull()
    expect(Array.isArray(data)).toBe(true)

    // Pick a published, joinable listing (if any exist) for the negative-path checks below.
    const now = Date.now()
    joinable =
      (data as Listing[] | null)?.find(
        (h) =>
          !h.membership_closed &&
          (!h.registration_deadline || new Date(h.registration_deadline).getTime() > now) &&
          (!h.ends_at || new Date(h.ends_at).getTime() > now),
      ) ?? null
  })

  it('creates a profile row automatically on sign-up', async () => {
    const { data, error } = await userClient.from('profiles').select('id').eq('id', userId)
    expect(error).toBeNull()
    expect(data!.length).toBe(1)
  })

  it('refuses anonymous joins', async (ctx) => {
    if (!joinable) return ctx.skip()
    const { error } = await anon
      .from('hackathon_memberships')
      .insert({ hackathon_id: joinable.id, user_id: userId })
    expect(error).not.toBeNull()
  })

  it('refuses a membership created on behalf of another user', async (ctx) => {
    if (!joinable) return ctx.skip()
    const { error } = await userClient
      .from('hackathon_memberships')
      .insert({ hackathon_id: joinable.id, user_id: crypto.randomUUID() })
    expect(error).not.toBeNull()
  })

  it('refuses a membership for a hackathon that does not exist', async () => {
    const { error } = await userClient
      .from('hackathon_memberships')
      .insert({ hackathon_id: crypto.randomUUID(), user_id: userId })
    expect(error).not.toBeNull()
  })

  it('hides other participants’ membership rows', async () => {
    const { data, error } = await userClient
      .from('hackathon_memberships')
      .select('id')
      .eq('user_id', crypto.randomUUID())
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('exposes no client delete path for memberships', async () => {
    const { error } = await userClient.from('hackathon_memberships').delete().eq('user_id', userId)
    // DELETE is not granted to authenticated (migration 0004), so the request is
    // refused with a permission-denied error (42501) before RLS is consulted.
    expect(error).not.toBeNull()
    expect(error!.code).toBe('42501')
    const { data } = await userClient.from('hackathon_memberships').select('id').eq('user_id', userId)
    expect(data).toEqual([])
  })

  it('refuses hackathon writes from non-admin participants', async () => {
    const { error: insertError } = await userClient.from('hackathons').insert({
      slug: `e2e-forbidden-${Date.now()}`,
      name: 'Should not exist',
      description: 'x',
      organiser: 'x',
      official_url: 'https://example.com',
    })
    expect(insertError).not.toBeNull()
    expect(hackathonErrorMessage(insertError)).toBe('You’re not allowed to do that.')

    // If a published listing exists, an update attempt must leave it untouched.
    // (RLS filters the row out, so the call may succeed with 0 rows affected.)
    if (joinable) {
      await userClient.from('hackathons').update({ name: 'Hacked' }).eq('id', joinable.id)
      const { data } = await anon.from('hackathons').select('name').eq('id', joinable.id).single()
      expect(data!.name).toBe(joinable.name)
    }
  })
})
