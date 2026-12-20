import { createContext, useContext } from 'react'
import type { Session, User } from '@supabase/supabase-js'

/**
 * - `loading`: the stored session is still being restored (first render after a reload).
 * - `unconfigured`: Supabase env variables are missing, so auth can't run.
 */
export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unconfigured'

export type AuthResult = { ok: true } | { ok: false; message: string }

export type SignUpResult =
  | { ok: true; needsEmailConfirmation: boolean }
  | { ok: false; message: string }

export type AuthContextValue = {
  status: AuthStatus
  session: Session | null
  user: User | null
  /**
   * Whether this account is a Matchyo administrator, decided by the
   * admin_roles table. null while the check is still in flight.
   */
  isAdmin: boolean | null
  signIn: (email: string, password: string) => Promise<AuthResult>
  /** Creates the account; `displayName` becomes the account's public name (profiles.display_name). */
  signUp: (email: string, password: string, displayName: string) => Promise<SignUpResult>
  signOut: () => Promise<AuthResult>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
