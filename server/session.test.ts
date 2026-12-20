import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Unit tests for the user-scoped session helper. createClient (and its
 * auth.getUser) are mocked so no network is touched. The assertions check
 * that the participant's JWT is the credential passed to PostgREST, that the
 * user id comes from Supabase Auth's verification (not decoded claims), and
 * that failures map to safe messages.
 */

type GetUserResult = { data: { user: { id: string } | null }; error: { message: string } | null }

const getUserMock = vi.fn(async (): Promise<GetUserResult> => ({ data: { user: { id: 'u1' } }, error: null }))
const createClientMock = vi.fn((..._args: unknown[]) => ({ auth: { getUser: getUserMock } }))

vi.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => createClientMock(...args),
}))

import { userClientFromRequest } from './session'

const env = {
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
}

/** Well-shaped token; its claims are never read — identity comes from auth.getUser. */
const token = 'header.payload.signature'

const requestWith = (authorization?: string) =>
  new Request('https://matchyo.test/api/interview/turn', {
    method: 'POST',
    headers: authorization ? { authorization } : undefined,
  })

beforeEach(() => {
  vi.clearAllMocks()
  getUserMock.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null })
})

describe('userClientFromRequest', () => {
  it('builds a client with the caller JWT and the verified user id', async () => {
    const result = await userClientFromRequest(requestWith(`Bearer ${token}`), env)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.userId).toBe('u1')
    }
    expect(getUserMock).toHaveBeenCalledWith(token)
    expect(createClientMock).toHaveBeenCalledWith('https://project.supabase.co', 'sb_publishable_test', {
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
  })

  it('accepts a lowercase bearer prefix', async () => {
    expect((await userClientFromRequest(requestWith(`bearer ${token}`), env)).ok).toBe(true)
  })

  it('returns 401 when the Auth server rejects the token', async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: { message: 'Invalid JWT' } })
    const result = await userClientFromRequest(requestWith(`Bearer ${token}`), env)
    expect(result).toMatchObject({ ok: false, status: 401 })
  })

  it('returns 401 when the Authorization header is missing', async () => {
    const result = await userClientFromRequest(requestWith(), env)
    expect(result).toMatchObject({ ok: false, status: 401 })
    expect(createClientMock).not.toHaveBeenCalled()
  })

  it('returns 401 for a non-Bearer header or a malformed token', async () => {
    expect(await userClientFromRequest(requestWith('Basic abc'), env)).toMatchObject({
      ok: false,
      status: 401,
    })
    expect(await userClientFromRequest(requestWith('Bearer not-a-jwt'), env)).toMatchObject({
      ok: false,
      status: 401,
    })
    expect(createClientMock).not.toHaveBeenCalled()
  })

  it('returns 500 when the server environment is not configured', async () => {
    expect(await userClientFromRequest(requestWith(`Bearer ${token}`), {})).toMatchObject({
      ok: false,
      status: 500,
    })
    expect(createClientMock).not.toHaveBeenCalled()
  })

  it('falls back to the VITE_ names when the server names are absent', async () => {
    const result = await userClientFromRequest(requestWith(`Bearer ${token}`), {
      VITE_SUPABASE_URL: 'https://project.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    })
    expect(result.ok).toBe(true)
    expect(createClientMock).toHaveBeenCalledWith(
      'https://project.supabase.co',
      'sb_publishable_test',
      expect.any(Object),
    )
  })
})
