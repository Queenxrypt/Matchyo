import { describe, expect, it } from 'vitest'
import { hasErrors, validateEmail, validateLogin, validateNewPassword, validateSignup } from './validation'

describe('validateEmail', () => {
  it('accepts a normal address, ignoring surrounding whitespace', () => {
    expect(validateEmail('  ada@example.com ')).toBeUndefined()
  })

  it.each(['', '   ', 'ada', 'ada@', 'ada@example', 'a b@example.com'])('rejects %j', (value) => {
    expect(validateEmail(value)).toBeDefined()
  })
})

describe('validateNewPassword', () => {
  it('requires at least 8 characters', () => {
    expect(validateNewPassword('')).toBe('Create a password.')
    expect(validateNewPassword('1234567')).toMatch(/at least 8/)
    expect(validateNewPassword('12345678')).toBeUndefined()
  })

  it('rejects passwords longer than 72 bytes', () => {
    expect(validateNewPassword('a'.repeat(72))).toBeUndefined()
    expect(validateNewPassword('a'.repeat(73))).toMatch(/at most 72/)
    // Multi-byte characters count by bytes, not characters.
    expect(validateNewPassword('é'.repeat(37))).toMatch(/at most 72/)
  })
})

describe('validateLogin', () => {
  it('reports missing fields', () => {
    const errors = validateLogin({ email: '', password: '' })
    expect(errors.email).toBeDefined()
    expect(errors.password).toBe('Enter your password.')
    expect(hasErrors(errors)).toBe(true)
  })

  it('does not apply new-password rules when logging in', () => {
    expect(hasErrors(validateLogin({ email: 'ada@example.com', password: 'short' }))).toBe(false)
  })
})

describe('validateSignup', () => {
  it('requires matching passwords', () => {
    const errors = validateSignup({
      displayName: 'Ada',
      email: 'ada@example.com',
      password: 'correct horse',
      confirmPassword: 'correct hose',
    })
    expect(errors).toEqual({ confirmPassword: 'Passwords do not match.' })
  })

  it('requires a display name that is not an email address', () => {
    const base = { email: 'ada@example.com', password: 'correct horse', confirmPassword: 'correct horse' }
    expect(validateSignup({ ...base, displayName: '  ' })).toEqual({ displayName: 'Enter a display name.' })
    expect(validateSignup({ ...base, displayName: 'ada@example.com' })).toEqual({
      displayName: 'Use a name, not an email address.',
    })
  })

  it('passes valid input', () => {
    const errors = validateSignup({
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'correct horse',
      confirmPassword: 'correct horse',
    })
    expect(hasErrors(errors)).toBe(false)
  })
})
