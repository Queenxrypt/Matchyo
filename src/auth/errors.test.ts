import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { authErrorMessage } from './errors'

describe('authErrorMessage', () => {
  it('maps known Supabase error codes to friendly messages', () => {
    expect(authErrorMessage(new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'))).toBe(
      'Incorrect email or password.',
    )
    expect(authErrorMessage(new AuthApiError('User already registered', 422, 'user_already_exists'))).toMatch(
      /already exists/,
    )
    expect(authErrorMessage(new AuthApiError('weak', 422, 'weak_password'))).toMatch(/too weak/)
  })

  it('treats any 429 as rate limiting', () => {
    expect(authErrorMessage(new AuthApiError('slow down', 429, undefined))).toMatch(/Too many attempts/)
  })

  it('reports network failures', () => {
    expect(authErrorMessage(new AuthRetryableFetchError('fetch failed', 0))).toMatch(/Couldn’t reach/)
    expect(authErrorMessage(new TypeError('Failed to fetch'))).toMatch(/Couldn’t reach/)
  })

  it('never echoes unknown server messages', () => {
    const message = authErrorMessage(new AuthApiError('internal db detail xyz', 500, 'unexpected_failure'))
    expect(message).toBe('Something went wrong. Please try again.')
    expect(authErrorMessage('weird')).toBe('Something went wrong. Please try again.')
  })
})
