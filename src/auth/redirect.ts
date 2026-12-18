export const DEFAULT_AUTHENTICATED_PATH = '/dashboard'

/**
 * Returns a safe in-app path to send the user to after signing in.
 *
 * Only same-origin absolute paths are accepted, so a crafted link cannot
 * redirect someone to an external site after login (open redirect).
 */
export function safeRedirectPath(candidate: unknown): string {
  if (typeof candidate !== 'string') return DEFAULT_AUTHENTICATED_PATH
  // Must start with a single "/" — rejects "//evil.com", "/\evil.com" and "https://…".
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\'))
    return DEFAULT_AUTHENTICATED_PATH
  // Never bounce back to an auth screen.
  if (/^\/(login|signup)(?=$|[/?#])/.test(candidate)) return DEFAULT_AUTHENTICATED_PATH
  return candidate
}

/** Shape of the router state RequireAuth passes to the login page. */
export type RedirectState = { from?: string }

export function redirectFromState(state: unknown): string {
  const from =
    state && typeof state === 'object' && 'from' in state ? (state as RedirectState).from : undefined
  return safeRedirectPath(from)
}
