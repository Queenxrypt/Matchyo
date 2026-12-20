/**
 * Server-side Supabase session helper.
 *
 * Builds a Supabase client that runs as the authenticated participant, using
 * the browser request's own JWT. Every query then goes through Row Level
 * Security and the transition functions see the real auth.uid(). No
 * service-role key is used or needed anywhere in Stage 4.
 *
 * Identity: the caller's user id is NOT read from the token's unverified
 * claims. It comes from Supabase Auth (auth.getUser), which validates the
 * token against the Auth server. The returned id is the only identity used
 * for anything beyond RLS (for example rate-limit keys).
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../src/lib/database.types'

export type UserClient = SupabaseClient<Database>

export type SessionResult =
  | { ok: true; client: UserClient; userId: string }
  | { ok: false; status: number; message: string }

type ServerEnv = Partial<
  Record<
    'SUPABASE_URL' | 'VITE_SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY' | 'VITE_SUPABASE_PUBLISHABLE_KEY',
    string
  >
>

/** Three dot-separated JWT segments; only a cheap pre-filter before the Auth server check. */
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

const BEARER = /^Bearer\s+(.+)$/i

const EXPIRED_MESSAGE = 'Your session has expired. Sign in and try again.'

/**
 * Builds a user-scoped client and the verified user id from a request's
 * Authorization header. Returns 401 when the header is missing, malformed or
 * rejected by Supabase Auth, and 500 when the server environment is not
 * configured. Messages are safe to return as-is.
 */
export async function userClientFromRequest(
  request: Request,
  env: ServerEnv = process.env,
): Promise<SessionResult> {
  const url = env.SUPABASE_URL?.trim() || env.VITE_SUPABASE_URL?.trim()
  const publishableKey =
    env.SUPABASE_PUBLISHABLE_KEY?.trim() || env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (!url || !publishableKey) {
    return { ok: false, status: 500, message: 'Matchyo’s server is not configured. Try again later.' }
  }

  const header = request.headers.get('authorization') ?? ''
  const token = BEARER.exec(header)?.[1]?.trim()
  if (!token || !JWT_SHAPE.test(token)) {
    return { ok: false, status: 401, message: EXPIRED_MESSAGE }
  }

  // The user's JWT replaces the default Authorization header, so PostgREST
  // authenticates as this participant and RLS applies to every query.
  const client = createClient<Database>(url, publishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  // Verify the token with the Supabase Auth server. The user id returned here
  // is the verified identity; nothing downstream trusts unsigned claims.
  const { data, error } = await client.auth.getUser(token)
  const userId = data?.user?.id
  if (error || !userId) {
    return { ok: false, status: 401, message: EXPIRED_MESSAGE }
  }

  return { ok: true, client, userId }
}
