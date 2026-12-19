import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { fetchIsAdmin } from '../hackathons/api'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import {
  AuthContext,
  type AuthContextValue,
  type AuthResult,
  type AuthStatus,
  type SignUpResult,
} from './AuthContext'
import { authErrorMessage } from './errors'

const NOT_CONFIGURED: { ok: false; message: string } = {
  ok: false,
  message: 'Accounts are unavailable because Supabase isn’t configured.',
}

/**
 * Owns the Supabase Auth session for the whole app.
 *
 * Supabase persists the session in localStorage. On load, `onAuthStateChange`
 * emits INITIAL_SESSION with the restored session (or null), and afterwards
 * emits SIGNED_IN, SIGNED_OUT and TOKEN_REFRESHED, including changes made in
 * other tabs, so this state always mirrors Supabase.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured()
  const [session, setSession] = useState<Session | null>(null)
  const [restored, setRestored] = useState(false)
  // Which user the admin check result belongs to; null while checking.
  const [adminCheck, setAdminCheck] = useState<{ userId: string; isAdmin: boolean } | null>(null)

  useEffect(() => {
    if (!configured) return
    const { data } = getSupabase().auth.onAuthStateChange((_event, nextSession) => {
      // Keep this callback synchronous: awaiting Supabase calls here can deadlock the client.
      setSession(nextSession)
      setRestored(true)
    })
    return () => data.subscription.unsubscribe()
  }, [configured])

  // Admin status comes from the admin_roles table (RLS: own row only).
  // Checked per user; a failed check simply means no admin UI is shown.
  const userId = session?.user?.id ?? null
  useEffect(() => {
    if (!configured || !userId) return
    let cancelled = false
    fetchIsAdmin(userId)
      .then((result) => {
        if (!cancelled) setAdminCheck({ userId, isAdmin: result })
      })
      .catch(() => {
        if (!cancelled) setAdminCheck({ userId, isAdmin: false })
      })
    return () => {
      cancelled = true
    }
  }, [configured, userId])

  // false when signed out; null while the check for this user is in flight.
  const isAdmin = !configured || !userId ? false : adminCheck?.userId === userId ? adminCheck.isAdmin : null

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!configured) return NOT_CONFIGURED
      try {
        const { error } = await getSupabase().auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (error) return { ok: false, message: authErrorMessage(error) }
        return { ok: true }
      } catch (error) {
        return { ok: false, message: authErrorMessage(error) }
      }
    },
    [configured],
  )

  const signUp = useCallback(
    async (email: string, password: string): Promise<SignUpResult> => {
      if (!configured) return NOT_CONFIGURED
      try {
        const { data, error } = await getSupabase().auth.signUp({ email: email.trim(), password })
        if (error) return { ok: false, message: authErrorMessage(error) }
        // With email confirmation disabled Supabase returns a session immediately.
        // If confirmation is ever re-enabled, there is no session until the link is clicked.
        return { ok: true, needsEmailConfirmation: !data.session }
      } catch (error) {
        return { ok: false, message: authErrorMessage(error) }
      }
    },
    [configured],
  )

  const signOut = useCallback(async (): Promise<AuthResult> => {
    if (!configured) return NOT_CONFIGURED
    try {
      // 'local' ends this browser's session only, not the user's other devices.
      const { error } = await getSupabase().auth.signOut({ scope: 'local' })
      if (error) return { ok: false, message: authErrorMessage(error) }
      return { ok: true }
    } catch (error) {
      return { ok: false, message: authErrorMessage(error) }
    }
  }, [configured])

  const status: AuthStatus = !configured
    ? 'unconfigured'
    : !restored
      ? 'loading'
      : session
        ? 'authenticated'
        : 'unauthenticated'

  const value = useMemo<AuthContextValue>(
    () => ({ status, session, user: session?.user ?? null, isAdmin, signIn, signUp, signOut }),
    [status, session, isAdmin, signIn, signUp, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
