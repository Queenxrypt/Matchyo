import { describe, expect, it } from 'vitest'
import {
  DISPLAY_NAME_MAX_LENGTH,
  displayNameFromMetadata,
  normalizeDisplayName,
  validateDisplayName,
} from './displayName'

describe('normalizeDisplayName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeDisplayName('  Ada   Lovelace \n')).toBe('Ada Lovelace')
  })
})

describe('validateDisplayName', () => {
  it('accepts a normal name', () => {
    expect(validateDisplayName('Ada Lovelace')).toBeUndefined()
  })

  it('requires a name, ignoring whitespace-only input', () => {
    expect(validateDisplayName('')).toBe('Enter a display name.')
    expect(validateDisplayName('    ')).toBe('Enter a display name.')
  })

  it('enforces the 80-character database limit, counting characters like Postgres', () => {
    expect(DISPLAY_NAME_MAX_LENGTH).toBe(80)
    expect(validateDisplayName('a'.repeat(80))).toBeUndefined()
    expect(validateDisplayName('a'.repeat(81))).toBe('Use at most 80 characters.')
    // 80 emoji are 160 UTF-16 units but 80 characters: allowed.
    expect(validateDisplayName('🙂'.repeat(80))).toBeUndefined()
  })

  it('never allows an email address as a public name', () => {
    expect(validateDisplayName('ada@example.com')).toBe('Use a name, not an email address.')
    expect(validateDisplayName('Ada @ Matchyo')).toBe('Use a name, not an email address.')
  })
})

describe('displayNameFromMetadata', () => {
  it('reads a valid sign-up name, normalised', () => {
    expect(displayNameFromMetadata({ display_name: '  Ada  L ' })).toBe('Ada L')
  })

  it('ignores missing, invalid or email-like values', () => {
    expect(displayNameFromMetadata(undefined)).toBeNull()
    expect(displayNameFromMetadata({})).toBeNull()
    expect(displayNameFromMetadata({ display_name: 42 })).toBeNull()
    expect(displayNameFromMetadata({ display_name: '   ' })).toBeNull()
    expect(displayNameFromMetadata({ display_name: 'ada@example.com' })).toBeNull()
  })
})
