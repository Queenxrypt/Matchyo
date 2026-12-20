import { describe, expect, it } from 'vitest'
import {
  FOLLOW_UP_DECISION_SCHEMA,
  PROFILE_EXTRACTION_SCHEMA,
  validateExtractedProfile,
  validateFollowUpDecision,
} from './schemas'
import { EMPTY_PROFILE_FIELDS, PROFILE_ITEM_MAX_LENGTH, PROFILE_MAX_ITEMS, PROFILE_TEXT_MAX_LENGTH } from '../src/interviews/logic'

/**
 * The validators are the trust boundary for model output: every shape and
 * limit violation must be rejected. Rules mirror migration 0005 and the
 * src/interviews/logic.ts validators they reuse.
 */

describe('validateFollowUpDecision', () => {
  it('accepts a decision to ask a follow-up and trims the question', () => {
    expect(validateFollowUpDecision({ ask_follow_up: true, question: '  Which stack?  ' })).toEqual({
      ask_follow_up: true,
      question: 'Which stack?',
    })
  })

  it('accepts a decision not to ask and discards any question text', () => {
    expect(validateFollowUpDecision({ ask_follow_up: false, question: 'ignored junk' })).toEqual({
      ask_follow_up: false,
      question: '',
    })
  })

  it('rejects non-objects, wrong types and missing keys', () => {
    expect(validateFollowUpDecision(null)).toBeNull()
    expect(validateFollowUpDecision('yes')).toBeNull()
    expect(validateFollowUpDecision({ ask_follow_up: 'true', question: 'x' })).toBeNull()
    expect(validateFollowUpDecision({ question: 'x' })).toBeNull()
    expect(validateFollowUpDecision({ ask_follow_up: true })).toBeNull()
  })

  it('rejects a follow-up decision with an unusable question', () => {
    expect(validateFollowUpDecision({ ask_follow_up: true, question: '   ' })).toBeNull()
    expect(
      validateFollowUpDecision({ ask_follow_up: true, question: 'q'.repeat(8001) }),
    ).toBeNull()
  })

  it('keeps the schema strict: both fields required, no extra properties', () => {
    const schema = FOLLOW_UP_DECISION_SCHEMA.schema
    expect(schema.required).toContain('ask_follow_up')
    expect(schema.required).toContain('question')
    expect(schema.additionalProperties).toBe(false)
  })
})

describe('validateExtractedProfile', () => {
  it('accepts a complete extraction and normalizes it', () => {
    const value = {
      skills: [' TypeScript ', 'React'],
      project_interests: ['dev tools'],
      experience_summary: '  Two years of building.  ',
      preferred_roles: ['frontend'],
      hackathon_goal: 'Ship Matchyo.',
      teammate_preferences: 'Direct communicators.',
    }
    expect(validateExtractedProfile(value)).toEqual({
      skills: ['TypeScript', 'React'],
      project_interests: ['dev tools'],
      experience_summary: 'Two years of building.',
      preferred_roles: ['frontend'],
      hackathon_goal: 'Ship Matchyo.',
      teammate_preferences: 'Direct communicators.',
    })
  })

  it('accepts an entirely empty extraction: nothing is invented', () => {
    expect(validateExtractedProfile({ ...EMPTY_PROFILE_FIELDS, skills: [] })).toEqual(
      EMPTY_PROFILE_FIELDS,
    )
  })

  it('treats a missing section as not mentioned (empty), but a wrongly typed one as invalid', () => {
    expect(validateExtractedProfile({ skills: ['TypeScript'] })).toEqual({
      ...EMPTY_PROFILE_FIELDS,
      skills: ['TypeScript'],
    })
    expect(validateExtractedProfile({ skills: 'TypeScript' })).toBeNull()
    expect(validateExtractedProfile({ skills: ['ok', 42] })).toBeNull()
    expect(validateExtractedProfile({ skills: ['ok'], hackathon_goal: 7 })).toBeNull()
  })

  it('rejects non-objects', () => {
    expect(validateExtractedProfile(null)).toBeNull()
    expect(validateExtractedProfile('profile')).toBeNull()
    expect(validateExtractedProfile([])).toBeNull()
  })

  it('rejects values past the migration 0005 limits', () => {
    const tooMany = {
      ...EMPTY_PROFILE_FIELDS,
      skills: Array.from({ length: PROFILE_MAX_ITEMS + 1 }, (_, i) => `skill ${i}`),
    }
    expect(validateExtractedProfile(tooMany)).toBeNull()

    const longItem = { ...EMPTY_PROFILE_FIELDS, preferred_roles: ['r'.repeat(PROFILE_ITEM_MAX_LENGTH + 1)] }
    expect(validateExtractedProfile(longItem)).toBeNull()

    const longText = { ...EMPTY_PROFILE_FIELDS, hackathon_goal: 'g'.repeat(PROFILE_TEXT_MAX_LENGTH + 1) }
    expect(validateExtractedProfile(longText)).toBeNull()
  })

  it('drops blank list items instead of rejecting them', () => {
    const value = { ...EMPTY_PROFILE_FIELDS, project_interests: ['', '   ', 'dev tools'] }
    expect(validateExtractedProfile(value)).toEqual({ ...EMPTY_PROFILE_FIELDS, project_interests: ['dev tools'] })
  })

  it('keeps the schema strict: all six sections required, no extra properties, limits encoded', () => {
    const schema = PROFILE_EXTRACTION_SCHEMA.schema
    expect(schema.required).toEqual([
      'skills',
      'project_interests',
      'experience_summary',
      'preferred_roles',
      'hackathon_goal',
      'teammate_preferences',
    ])
    expect(schema.additionalProperties).toBe(false)
    const skills = (schema.properties as Record<string, { maxItems?: number; items?: { maxLength?: number } }>).skills
    expect(skills.maxItems).toBe(PROFILE_MAX_ITEMS)
    expect(skills.items?.maxLength).toBe(PROFILE_ITEM_MAX_LENGTH)
    const goal = (schema.properties as Record<string, { maxLength?: number }>).hackathon_goal
    expect(goal.maxLength).toBe(PROFILE_TEXT_MAX_LENGTH)
  })
})
