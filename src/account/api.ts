import { getSupabase } from '../lib/supabase'
import { displayNameFromMetadata, normalizeDisplayName, validateDisplayName } from './displayName'

/**
 * Reads and writes the signed-in account's own display name in
 * public.profiles. Row Level Security limits both to the caller's own row
 * (profiles_select_own / profiles_update_own, migration 0004), and the only
 * column clients may update is display_name.
 */

export type SaveDisplayNameResult = { ok: true; displayName: string } | { ok: false; message: string }

const SAVE_FAILED = 'Couldn’t save your display name. Please try again.'

/** The account's display name, or null when none is set. Throws on a read failure. */
export async function fetchMyDisplayName(userId: string): Promise<string | null> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('display_name')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  const name = (data as { display_name: string | null } | null)?.display_name ?? null
  return name && name.trim() ? name : null
}

/** Validates, normalises and saves the account's display name. Never throws. */
export async function saveMyDisplayName(userId: string, raw: string): Promise<SaveDisplayNameResult> {
  const invalid = validateDisplayName(raw)
  if (invalid) return { ok: false, message: invalid }
  const displayName = normalizeDisplayName(raw)
  try {
    const { data, error } = await getSupabase()
      .from('profiles')
      .update({ display_name: displayName })
      .eq('id', userId)
      .select('display_name')
    // RLS turns an update of someone else's (or a missing) row into zero rows,
    // not an error, so a successful save must come back with exactly our row.
    if (error || !Array.isArray(data) || data.length !== 1) return { ok: false, message: SAVE_FAILED }
    return { ok: true, displayName }
  } catch {
    return { ok: false, message: SAVE_FAILED }
  }
}

/**
 * Sign-in safety net: returns the account's display name, first saving the
 * name chosen at sign-up (kept in user metadata) if it never reached
 * profiles — for example when email confirmation meant there was no session
 * at sign-up, or the first save failed. Throws only if the read fails.
 */
export async function ensureMyDisplayName(user: {
  id: string
  user_metadata?: unknown
}): Promise<string | null> {
  const current = await fetchMyDisplayName(user.id)
  if (current) return current
  const fromSignUp = displayNameFromMetadata(user.user_metadata)
  if (!fromSignUp) return null
  const saved = await saveMyDisplayName(user.id, fromSignUp)
  return saved.ok ? saved.displayName : null
}
