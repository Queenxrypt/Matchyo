import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { readPublicEnv } from './env'

/**
 * Browser Supabase client.
 *
 * Uses only the project URL and the public publishable key. Access control is
 * enforced by Row Level Security in the database, not by this client.
 * Privileged operations (service-role key, Fireworks AI) run server-side only.
 */

export type MatchyoSupabaseClient = SupabaseClient<Database>

let client: MatchyoSupabaseClient | null = null

export class SupabaseConfigError extends Error {
  readonly missing: string[]

  constructor(missing: string[]) {
    super(`Supabase is not configured. Missing: ${missing.join(', ')}. See .env.example.`)
    this.name = 'SupabaseConfigError'
    this.missing = missing
  }
}

export function getSupabase(): MatchyoSupabaseClient {
  if (client) return client

  const result = readPublicEnv()
  if (!result.ok) throw new SupabaseConfigError(result.missing)

  client = createClient<Database>(result.env.supabaseUrl, result.env.supabasePublishableKey, {
    auth: {
      // Keep the session in localStorage so it survives page reloads, and
      // refresh the access token before it expires. Passwords are never stored
      // by Matchyo; Supabase Auth handles credentials.
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
  return client
}

export function isSupabaseConfigured(): boolean {
  return readPublicEnv().ok
}
