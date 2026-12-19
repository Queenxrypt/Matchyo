/**
 * Maps database errors from Supabase (PostgrestError-shaped) to safe messages.
 * Raw server messages are never shown to users.
 */

type PostgrestLike = { code?: string | null; message?: string | null }

function isPostgrestLike(error: unknown): error is PostgrestLike {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    ('message' in error || 'details' in error)
  )
}

/**
 * `context` picks the wording for a unique-constraint violation (23505):
 * a participant joining twice, or an administrator saving a listing whose
 * slug is already taken.
 */
export type ErrorContext = 'join' | 'admin'

export function hackathonErrorMessage(error: unknown, context: ErrorContext = 'join'): string {
  if (isPostgrestLike(error)) {
    switch (error.code) {
      case '23505':
        return context === 'admin'
          ? 'That URL slug is already in use.'
          : 'You’ve already joined this hackathon.'
      case '42501':
        return 'You’re not allowed to do that.'
      case '23514':
        return 'Some details don’t look right. Check them and try again.'
    }
  }
  if (error instanceof TypeError) return 'Couldn’t reach the server. Check your connection and try again.'
  return 'Something went wrong. Please try again.'
}
