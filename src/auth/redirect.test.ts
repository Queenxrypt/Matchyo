import { describe, expect, it } from 'vitest'
import { DEFAULT_AUTHENTICATED_PATH, redirectFromState, safeRedirectPath } from './redirect'

describe('safeRedirectPath', () => {
  it('keeps in-app paths, including query and hash', () => {
    expect(safeRedirectPath('/dashboard')).toBe('/dashboard')
    expect(safeRedirectPath('/dashboard?tab=1#top')).toBe('/dashboard?tab=1#top')
  })

  it.each([
    undefined,
    null,
    42,
    '',
    'dashboard',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    'javascript:alert(1)',
  ])('falls back to the dashboard for unsafe value %j', (value) => {
    expect(safeRedirectPath(value)).toBe(DEFAULT_AUTHENTICATED_PATH)
  })

  it.each(['/login', '/signup', '/login?x=1', '/signup#a'])('never redirects back to %s', (value) => {
    expect(safeRedirectPath(value)).toBe(DEFAULT_AUTHENTICATED_PATH)
  })

  it('does not confuse similarly named routes with auth screens', () => {
    expect(safeRedirectPath('/login-help')).toBe('/login-help')
  })
})

describe('redirectFromState', () => {
  it('reads the "from" path set by RequireAuth', () => {
    expect(redirectFromState({ from: '/dashboard?x=1' })).toBe('/dashboard?x=1')
  })

  it('handles missing or malformed state', () => {
    expect(redirectFromState(null)).toBe(DEFAULT_AUTHENTICATED_PATH)
    expect(redirectFromState('oops')).toBe(DEFAULT_AUTHENTICATED_PATH)
    expect(redirectFromState({ from: '//evil.example' })).toBe(DEFAULT_AUTHENTICATED_PATH)
  })
})
