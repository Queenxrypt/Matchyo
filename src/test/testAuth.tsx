import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import type { User } from '@supabase/supabase-js'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext, type AuthContextValue, type AuthStatus } from '../auth/AuthContext'

export const testUser = {
  id: 'u1',
  email: 'ada@example.com',
  created_at: '2026-12-01T00:00:00Z',
} as unknown as User

type RenderWithAuthOptions = {
  status?: AuthStatus
  user?: User | null
  isAdmin?: boolean | null
}

/** Renders a page inside a router with a directly supplied auth context value. */
export function renderWithAuth(ui: ReactNode, options: RenderWithAuthOptions = {}) {
  const { status = 'authenticated', user = testUser, isAdmin = false } = options
  const value: AuthContextValue = {
    status,
    session: null,
    user,
    isAdmin,
    signIn: async () => ({ ok: true }),
    signUp: async () => ({ ok: true, needsEmailConfirmation: false }),
    signOut: async () => ({ ok: true }),
  }
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AuthContext.Provider>,
  )
}
