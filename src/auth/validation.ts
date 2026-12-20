/**
 * Client-side validation for the auth forms. These checks give fast feedback;
 * Supabase Auth remains the authority and re-validates everything server-side.
 */

import { validateDisplayName } from '../account/displayName'

export const PASSWORD_MIN_LENGTH = 8
// bcrypt, which Supabase uses for password hashing, only reads the first 72 bytes.
export const PASSWORD_MAX_LENGTH = 72

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type FieldErrors<Field extends string> = Partial<Record<Field, string>>

export function validateEmail(raw: string): string | undefined {
  const email = raw.trim()
  if (!email) return 'Enter your email address.'
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return 'Enter a valid email address.'
  return undefined
}

export function validateNewPassword(password: string): string | undefined {
  if (!password) return 'Create a password.'
  if (password.length < PASSWORD_MIN_LENGTH)
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_LENGTH)
    return `Use at most ${PASSWORD_MAX_LENGTH} characters.`
  return undefined
}

export type LoginFields = { email: string; password: string }

export function validateLogin(values: LoginFields): FieldErrors<keyof LoginFields> {
  const errors: FieldErrors<keyof LoginFields> = {}
  const email = validateEmail(values.email)
  if (email) errors.email = email
  if (!values.password) errors.password = 'Enter your password.'
  return errors
}

export type SignupFields = { displayName: string; email: string; password: string; confirmPassword: string }

export function validateSignup(values: SignupFields): FieldErrors<keyof SignupFields> {
  const errors: FieldErrors<keyof SignupFields> = {}
  const displayName = validateDisplayName(values.displayName)
  if (displayName) errors.displayName = displayName
  const email = validateEmail(values.email)
  if (email) errors.email = email
  const password = validateNewPassword(values.password)
  if (password) errors.password = password
  if (!values.confirmPassword) errors.confirmPassword = 'Confirm your password.'
  else if (values.confirmPassword !== values.password)
    errors.confirmPassword = 'Passwords do not match.'
  return errors
}

export function hasErrors(errors: Record<string, string | undefined>): boolean {
  return Object.values(errors).some(Boolean)
}
