import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Session } from '@supabase/supabase-js'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue, type AuthStatus } from '../auth/AuthContext'
import { routes } from './router'

/**
 * Exercises the real routes, guards and forms with an in-memory auth backend
 * standing in for Supabase (live Supabase is covered by the integration test).
 */

// The dashboard reads the account display name; serve it from memory here.
vi.mock('../account/api', () => ({
  ensureMyDisplayName: vi.fn(async () => 'Ada Lovelace'),
  saveMyDisplayName: vi.fn(async (_id: string, name: string) => ({ ok: true, displayName: name })),
}))

const session = {
  user: { id: 'u1', email: 'ada@example.com', created_at: '2026-12-18T00:00:00Z' },
} as unknown as Session

type Backend = {
  signIn: AuthContextValue['signIn']
  signUp: AuthContextValue['signUp']
  signOut: AuthContextValue['signOut']
}

let setStatus: (status: AuthStatus) => void = () => {}

function FakeAuthProvider({
  initial,
  backend,
  children,
}: {
  initial: AuthStatus
  backend: Partial<Backend> & { isAdmin?: boolean | null }
  children: ReactNode
}) {
  const [status, setStatusState] = useState<AuthStatus>(initial)
  useEffect(() => {
    setStatus = setStatusState
  }, [])

  const value = useMemo<AuthContextValue>(() => {
    const current = status === 'authenticated' ? session : null
    return {
      status,
      session: current,
      user: current?.user ?? null,
      isAdmin: backend.isAdmin ?? false,
      signIn: async (email, password) => {
        const result = backend.signIn ? await backend.signIn(email, password) : { ok: true as const }
        if (result.ok) setStatusState('authenticated')
        return result
      },
      signUp: async (email, password, displayName) => {
        const result = backend.signUp
          ? await backend.signUp(email, password, displayName)
          : { ok: true as const, needsEmailConfirmation: false }
        if (result.ok && !result.needsEmailConfirmation) setStatusState('authenticated')
        return result
      },
      signOut: async () => {
        const result = backend.signOut ? await backend.signOut() : { ok: true as const }
        if (result.ok) setStatusState('unauthenticated')
        return result
      },
    }
  }, [status, backend])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

function renderApp(path: string, initial: AuthStatus, backend: Partial<Backend> = {}) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <FakeAuthProvider initial={initial} backend={backend}>
      <RouterProvider router={router} />
    </FakeAuthProvider>,
  )
  return router
}

function fill(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

describe('protected routes', () => {
  it('redirects signed-out visitors from /dashboard to /login', async () => {
    const router = renderApp('/dashboard', 'unauthenticated')
    expect(await screen.findByRole('heading', { name: 'Welcome back.' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('shows a loading state while the session is restored, then the page', async () => {
    const router = renderApp('/dashboard', 'loading')
    expect(screen.getByText(/Checking your session/)).toBeTruthy()
    act(() => setStatus('authenticated'))
    expect(await screen.findByRole('heading', { name: 'You’re signed in.' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/dashboard')
  })

  it('shows the display name on the dashboard, never the email or member-since date', async () => {
    renderApp('/dashboard', 'authenticated')
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy()
    expect(screen.queryByText(/ada@example\.com/)).toBeNull()
    expect(screen.queryByText(/Member since/)).toBeNull()
  })

  it('treats an unconfigured backend as signed out', async () => {
    const router = renderApp('/dashboard', 'unconfigured')
    expect(await screen.findByText(/Supabase isn’t configured/)).toBeTruthy()
    expect(router.state.location.pathname).toBe('/login')
  })
})

describe('login', () => {
  it('validates before calling Supabase', async () => {
    const signIn = vi.fn()
    renderApp('/login', 'unauthenticated', { signIn })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByText('Enter your email address.')).toBeTruthy()
    expect(screen.getByText('Enter your password.')).toBeTruthy()
    expect(signIn).not.toHaveBeenCalled()
  })

  it('shows authentication errors and stays on the page', async () => {
    const router = renderApp('/login', 'unauthenticated', {
      signIn: async () => ({ ok: false, message: 'Incorrect email or password.' }),
    })
    fill('Email', 'ada@example.com')
    fill('Password', 'wrong-password')
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect email or password.')
    expect(router.state.location.pathname).toBe('/login')
  })

  it('returns the user to the page they originally requested', async () => {
    const router = renderApp('/dashboard?from=test', 'unauthenticated')
    await screen.findByRole('heading', { name: 'Welcome back.' })
    fill('Email', 'ada@example.com')
    fill('Password', 'correct horse')
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    await screen.findByRole('heading', { name: 'You’re signed in.' })
    expect(router.state.location.pathname + router.state.location.search).toBe('/dashboard?from=test')
  })

  it('redirects already signed-in users away from /login and /signup', async () => {
    const router = renderApp('/login', 'authenticated')
    await screen.findByRole('heading', { name: 'You’re signed in.' })
    expect(router.state.location.pathname).toBe('/dashboard')

    cleanup()
    const router2 = renderApp('/signup', 'authenticated')
    await screen.findByRole('heading', { name: 'You’re signed in.' })
    expect(router2.state.location.pathname).toBe('/dashboard')
  })
})

describe('sign-up', () => {
  it('checks the password rules and confirmation', async () => {
    const signUp = vi.fn()
    renderApp('/signup', 'unauthenticated', { signUp })
    fill('Display name', 'Ada')
    fill('Email', 'ada@example.com')
    fill('Password', 'short')
    fill('Confirm password', 'different')
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Use at least 8 characters.')).toBeTruthy()
    expect(screen.getByText('Passwords do not match.')).toBeTruthy()
    expect(signUp).not.toHaveBeenCalled()
  })

  it('requires a display name, and refuses an email address as one', async () => {
    const signUp = vi.fn()
    renderApp('/signup', 'unauthenticated', { signUp })
    fill('Email', 'ada@example.com')
    fill('Password', 'correct horse')
    fill('Confirm password', 'correct horse')
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Enter a display name.')).toBeTruthy()
    fill('Display name', 'ada@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Use a name, not an email address.')).toBeTruthy()
    expect(signUp).not.toHaveBeenCalled()
  })

  it('signs the new user in with their display name and redirects to the dashboard', async () => {
    const signUp = vi.fn(async () => ({ ok: true as const, needsEmailConfirmation: false }))
    const router = renderApp('/signup', 'unauthenticated', { signUp })
    fill('Display name', 'Ada Lovelace')
    fill('Email', ' ada@example.com ')
    fill('Password', 'correct horse')
    fill('Confirm password', 'correct horse')
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await screen.findByRole('heading', { name: 'You’re signed in.' })
    // Email inputs strip surrounding whitespace; AuthProvider trims again as a safeguard.
    expect(signUp).toHaveBeenCalledWith('ada@example.com', 'correct horse', 'Ada Lovelace')
    expect(router.state.location.pathname).toBe('/dashboard')
  })

  it('asks the user to confirm their email if Supabase requires it', async () => {
    renderApp('/signup', 'unauthenticated', {
      signUp: async () => ({ ok: true, needsEmailConfirmation: true }),
    })
    fill('Display name', 'Ada')
    fill('Email', 'ada@example.com')
    fill('Password', 'correct horse')
    fill('Confirm password', 'correct horse')
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect((await screen.findByRole('status')).textContent).toMatch(/Check your inbox/)
  })

  it('shows an error for an existing account', async () => {
    renderApp('/signup', 'unauthenticated', {
      signUp: async () => ({ ok: false, message: 'An account with this email already exists.' }),
    })
    fill('Display name', 'Ada')
    fill('Email', 'ada@example.com')
    fill('Password', 'correct horse')
    fill('Confirm password', 'correct horse')
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/already exists/)
  })
})

describe('logout', () => {
  it('signs out from the dashboard and returns home with signed-out header', async () => {
    const router = renderApp('/dashboard', 'authenticated')
    await screen.findByRole('heading', { name: 'You’re signed in.' })
    // One "Log out" in the header and one on the dashboard card.
    fireEvent.click(screen.getAllByRole('button', { name: 'Log out' })[0])
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(await screen.findByRole('link', { name: 'Get started' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull()
  })

  it('keeps the user signed in and shows an error if sign-out fails', async () => {
    const router = renderApp('/dashboard', 'authenticated', {
      signOut: async () => ({ ok: false, message: 'Couldn’t reach the server.' }),
    })
    await screen.findByRole('heading', { name: 'You’re signed in.' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Log out' })[1])
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn’t reach/)
    expect(router.state.location.pathname).toBe('/dashboard')
  })
})

describe('header', () => {
  it('links to login and sign-up when signed out', async () => {
    renderApp('/', 'unauthenticated')
    expect((await screen.findByRole('link', { name: 'Log in' })).getAttribute('href')).toBe('/login')
    expect(screen.getByRole('link', { name: 'Get started' }).getAttribute('href')).toBe('/signup')
  })
})
