/**
 * Typed access to browser-safe environment variables.
 *
 * Only the Supabase project URL and the public publishable key belong here.
 * Server secrets must never be read from browser code.
 */

export type PublicEnv = {
  supabaseUrl: string
  supabasePublishableKey: string
}

export type EnvResult =
  | { ok: true; env: PublicEnv }
  | { ok: false; missing: string[] }

export function readPublicEnv(): EnvResult {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
  const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''

  const missing: string[] = []
  if (!supabaseUrl) missing.push('VITE_SUPABASE_URL')
  if (!supabasePublishableKey) missing.push('VITE_SUPABASE_PUBLISHABLE_KEY')

  if (missing.length > 0) return { ok: false, missing }
  return { ok: true, env: { supabaseUrl, supabasePublishableKey } }
}
