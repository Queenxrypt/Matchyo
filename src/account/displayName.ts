/**
 * Account display name: the one public identity a participant has across
 * Matchyo (stored in profiles.display_name, shown to other participants on
 * teammate recommendations). Never an email address, and never per-hackathon.
 */

/** Mirrors the profiles.display_name check constraint (1-80 characters, migration 0001). */
export const DISPLAY_NAME_MAX_LENGTH = 80

/** Trims and collapses internal whitespace ("  Ada   L " -> "Ada L"). */
export function normalizeDisplayName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

/** Returns an error message, or undefined when the name is acceptable. */
export function validateDisplayName(raw: string): string | undefined {
  const name = normalizeDisplayName(raw)
  if (!name) return 'Enter a display name.'
  // Count characters the way Postgres char_length does (code points, not UTF-16 units).
  if ([...name].length > DISPLAY_NAME_MAX_LENGTH) return `Use at most ${DISPLAY_NAME_MAX_LENGTH} characters.`
  // Display names are public; an email address must never become one.
  if (name.includes('@')) return 'Use a name, not an email address.'
  return undefined
}

/**
 * The display name chosen at sign-up, read from the account's user metadata,
 * or null when it is missing or not a valid display name.
 */
export function displayNameFromMetadata(metadata: unknown): string | null {
  if (typeof metadata !== 'object' || metadata === null) return null
  const value = (metadata as Record<string, unknown>).display_name
  if (typeof value !== 'string' || validateDisplayName(value)) return null
  return normalizeDisplayName(value)
}
