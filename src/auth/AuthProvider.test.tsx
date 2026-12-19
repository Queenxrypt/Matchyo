import { act, render, screen, waitFor } from '@testing-library/react'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuth } from './AuthContext'
import { AuthProvider } from './AuthProvider'

type Listener = (event: AuthChangeEvent, session: Session | null) => void

const fake = vi.hoisted(() => ({
  configured: true,
  listener: null as null | ((event: string, session: unknown) => void),
  unsubscribe: () => {},
  adminRows: [] as Array<{ user_id: string }>,
  signInWithPassword: (() => Promise.resolve({ data: {}, error: null })) as (
    args: unknown,
  ) => Promise<{ data: unknown; error: unknown }>,
  signUp: (() => Promise.resolve({ data: { session: null }, error: null })) as (
    args: unknown,
  ) => Promise<{ data: { session: unknown }; error: unknown }>,
  signOut: (() => Promise.resolve({ error: null })) as (args: unknown) => Promise<{ error: unknown }>,
}))

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: () => fake.configured,
  getSupabase: () => ({
    auth: {
      onAuthStateChange: (callback: Listener) => {
        fake.listener = callback as typeof fake.listener
        return { data: { subscription: { unsubscribe: () => fake.unsubscribe() } } }
      },
      signInWithPassword: (args: unknown) => fake.signInWithPassword(args),
      signUp: (args: unknown) => fake.signUp(args),
      signOut: (args: unknown) => fake.signOut(args),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          limit: () => Promise.resolve({ data: fake.adminRows, error: null }),
        }),
      }),
    }),
  }),
}))

const session = { user: { id: 'u1', email: 'ada@example.com' } } as unknown as Session

let latest: ReturnType<typeof useAuth>
function Probe() {
  const auth = useAuth()
  useEffect(() => {
    latest = auth
  })
  return <p data-testid="status">{auth.status}</p>
}

function emit(event: AuthChangeEvent, next: Session | null) {
  act(() => fake.listener?.(event, next))
}

beforeEach(() => {
  fake.configured = true
  fake.listener = null
  fake.adminRows = []
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AuthProvider', () => {
  it('stays loading until Supabase reports the restored session', () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(screen.getByTestId('status').textContent).toBe('loading')

    emit('INITIAL_SESSION', session)
    expect(screen.getByTestId('status').textContent).toBe('authenticated')
    expect(latest.user?.email).toBe('ada@example.com')
  })

  it('is unauthenticated when no session was stored', () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', null)
    expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
  })

  it('follows sign-in and sign-out events (including from other tabs)', () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', null)
    emit('SIGNED_IN', session)
    expect(screen.getByTestId('status').textContent).toBe('authenticated')
    emit('SIGNED_OUT', null)
    expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
  })

  it('unsubscribes on unmount', () => {
    const unsubscribe = vi.spyOn(fake, 'unsubscribe')
    const { unmount } = render(<AuthProvider><Probe /></AuthProvider>)
    unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('treats an unconfigured backend as signed out', async () => {
    fake.configured = false
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(screen.getByTestId('status').textContent).toBe('unconfigured')
    await expect(latest.signIn('a@b.co', 'x')).resolves.toMatchObject({ ok: false })
  })

  it('marks administrators using their admin_roles row', async () => {
    fake.adminRows = [{ user_id: 'u1' }]
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(latest.isAdmin).toBe(true))
  })

  it('leaves isAdmin false for accounts without an admin_roles row', async () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(latest.isAdmin).toBe(false))
  })

  it('resets isAdmin when the user signs out', async () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(latest.isAdmin).toBe(false))
    emit('SIGNED_OUT', null)
    await waitFor(() => expect(latest.isAdmin).toBe(false))
  })

  it('trims the email and maps sign-in errors', async () => {
    const { AuthApiError } = await import('@supabase/supabase-js')
    const signIn = vi
      .spyOn(fake, 'signInWithPassword')
      .mockResolvedValue({ data: {}, error: new AuthApiError('bad', 400, 'invalid_credentials') })
    render(<AuthProvider><Probe /></AuthProvider>)

    const result = await latest.signIn('  ada@example.com ', 'pw')
    expect(signIn).toHaveBeenCalledWith({ email: 'ada@example.com', password: 'pw' })
    expect(result).toEqual({ ok: false, message: 'Incorrect email or password.' })
  })

  it('reports whether sign-up needs email confirmation', async () => {
    render(<AuthProvider><Probe /></AuthProvider>)

    vi.spyOn(fake, 'signUp').mockResolvedValueOnce({ data: { session }, error: null })
    await expect(latest.signUp('ada@example.com', 'password1')).resolves.toEqual({
      ok: true,
      needsEmailConfirmation: false,
    })

    vi.spyOn(fake, 'signUp').mockResolvedValueOnce({ data: { session: null }, error: null })
    await expect(latest.signUp('ada@example.com', 'password1')).resolves.toEqual({
      ok: true,
      needsEmailConfirmation: true,
    })
  })

  it('signs out of this browser only', async () => {
    const signOut = vi.spyOn(fake, 'signOut')
    render(<AuthProvider><Probe /></AuthProvider>)
    await expect(latest.signOut()).resolves.toEqual({ ok: true })
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('turns thrown network errors into a result instead of crashing', async () => {
    vi.spyOn(fake, 'signInWithPassword').mockRejectedValue(new TypeError('Failed to fetch'))
    render(<AuthProvider><Probe /></AuthProvider>)
    await expect(latest.signIn('ada@example.com', 'pw')).resolves.toMatchObject({
      ok: false,
      message: expect.stringMatching(/Couldn’t reach/),
    })
  })
})
