import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { readPublicEnv } from '../lib/env'
import { authErrorMessage } from './errors'

/**
 * Live test against the Supabase project in .env.local (npm run test:integration).
 *
 * Creates ONE clearly labelled test account per run: matchyo-e2e-<timestamp>@example.com.
 * It never deletes or modifies any other account. Test accounts can be removed
 * from Supabase > Authentication > Users by searching "matchyo-e2e".
 *
 * A shared in-memory storage stands in for the browser's localStorage so a
 * fresh client can prove that a stored session is restored after a "reload".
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
    size: () => data.size,
  }
}

// Same options as src/lib/supabase.ts, with an injectable storage.
function browserLikeClient(storage: ReturnType<typeof memoryStorage>): SupabaseClient {
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storage },
  })
}

const email = `matchyo-e2e-${Date.now()}@example.com`
const password = `e2e-${crypto.randomUUID()}`

describe('Supabase Auth (live)', () => {
  const storage = memoryStorage()
  let userId = ''

  beforeAll(() => {
    console.info(`[integration] test account: ${email}`)
  })

  it('registers a new account and signs it in immediately (email confirmation off)', async () => {
    const client = browserLikeClient(storage)
    const { data, error } = await client.auth.signUp({ email, password })
    expect(error).toBeNull()
    expect(data.user?.email).toBe(email)
    expect(data.session).not.toBeNull()
    userId = data.user!.id
    expect(storage.size()).toBeGreaterThan(0)
  })

  it('restores the stored session in a fresh client (page reload)', async () => {
    const reloaded = browserLikeClient(storage)
    const { data: sessionData } = await reloaded.auth.getSession()
    expect(sessionData.session?.user.id).toBe(userId)
    // getUser validates the access token with the Supabase Auth server.
    const { data: userData, error } = await reloaded.auth.getUser()
    expect(error).toBeNull()
    expect(userData.user?.email).toBe(email)
  })

  it('logs out and clears the stored session', async () => {
    const client = browserLikeClient(storage)
    const { error } = await client.auth.signOut({ scope: 'local' })
    expect(error).toBeNull()
    const afterReload = browserLikeClient(storage)
    const { data } = await afterReload.auth.getSession()
    expect(data.session).toBeNull()
  })

  it('rejects a wrong password with a friendly message', async () => {
    const client = browserLikeClient(memoryStorage())
    const { data, error } = await client.auth.signInWithPassword({ email, password: `${password}-wrong` })
    expect(data.session).toBeNull()
    expect(error?.code).toBe('invalid_credentials')
    expect(authErrorMessage(error)).toBe('Incorrect email or password.')
  })

  it('logs in with the correct password', async () => {
    const client = browserLikeClient(storage)
    const { data, error } = await client.auth.signInWithPassword({ email, password })
    expect(error).toBeNull()
    expect(data.session?.user.id).toBe(userId)
    await client.auth.signOut({ scope: 'local' })
  })

  it('refuses to register the same email twice', async () => {
    const client = browserLikeClient(memoryStorage())
    const { data, error } = await client.auth.signUp({ email, password })
    expect(data.session).toBeNull()
    expect(error).not.toBeNull()
    expect(authErrorMessage(error)).toMatch(/already exists/)
  })
})
