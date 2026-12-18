import { isAuthApiError, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'

/**
 * Maps Supabase Auth errors to clear, safe messages for the auth forms.
 * Raw server messages are not shown so internal details aren't leaked.
 */
export function authErrorMessage(error: unknown): string {
  if (isAuthError(error)) {
    switch (error.code) {
      case 'invalid_credentials':
        return 'Incorrect email or password.'
      case 'user_already_exists':
      case 'email_exists':
        return 'An account with this email already exists. Try logging in instead.'
      case 'weak_password':
        return 'That password is too weak. Choose a longer or less common password.'
      case 'email_address_invalid':
        return 'That email address can’t be used. Check it and try again.'
      case 'email_not_confirmed':
        return 'Confirm your email address before logging in.'
      case 'signup_disabled':
      case 'email_provider_disabled':
        return 'New sign-ups are currently disabled.'
      case 'over_request_rate_limit':
      case 'over_email_send_rate_limit':
        return 'Too many attempts. Wait a moment and try again.'
    }
    if (isAuthApiError(error) && error.status === 429)
      return 'Too many attempts. Wait a moment and try again.'
    if (isAuthRetryableFetchError(error))
      return 'Couldn’t reach the server. Check your connection and try again.'
  }
  if (error instanceof TypeError) return 'Couldn’t reach the server. Check your connection and try again.'
  return 'Something went wrong. Please try again.'
}
