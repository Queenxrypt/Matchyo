/**
 * Structured-output schema and hand-written validator for the Fireworks
 * profile-extraction call (no validator dependency, per the approved Stage 4
 * decisions). The interview itself uses six fixed questions and no AI.
 *
 * The JSON schema is sent to the model via response_format; the validator
 * re-checks every response here before it is used, because the model is
 * never trusted. Validation rules mirror migration 0005 exactly.
 */

import {
  PROFILE_ITEM_MAX_LENGTH,
  PROFILE_MAX_ITEMS,
  PROFILE_TEXT_MAX_LENGTH,
  hasProfileErrors,
  normalizeProfileFields,
  validateProfileFields,
} from '../src/interviews/logic.js'
import type { ProfileFields } from '../src/interviews/types.js'

/* ----------------------------------------------------- profile extraction */

export type ExtractedProfile = ProfileFields

const textProperty = (description: string) => ({
  type: 'string',
  maxLength: PROFILE_TEXT_MAX_LENGTH,
  description,
})

const listProperty = (description: string) => ({
  type: 'array',
  items: { type: 'string', maxLength: PROFILE_ITEM_MAX_LENGTH },
  maxItems: PROFILE_MAX_ITEMS,
  description,
})

/** Schema sent to the model: the six structured profile sections. */
export const PROFILE_EXTRACTION_SCHEMA = {
  name: 'participant_profile',
  schema: {
    type: 'object',
    properties: {
      skills: listProperty('Skills and strengths the participant actually described. Empty when not mentioned.'),
      project_interests: listProperty('Kinds of projects that interest them. Empty when not mentioned.'),
      experience_summary: textProperty('A short summary of their building experience. Empty when not mentioned.'),
      preferred_roles: listProperty('Team roles they would prefer. Empty when not mentioned.'),
      hackathon_goal: textProperty('What they want to build at this hackathon. Empty when not mentioned.'),
      teammate_preferences: textProperty('What they hope to find in teammates. Empty when not mentioned.'),
    },
    required: [
      'skills',
      'project_interests',
      'experience_summary',
      'preferred_roles',
      'hackathon_goal',
      'teammate_preferences',
    ],
    additionalProperties: false,
  },
} as const

/**
 * Validates a model response against the extraction schema and the migration
 * 0005 field rules (limits applied after normalisation, blank items dropped).
 * Empty sections are valid: information is only ever extracted, never invented.
 */
export function validateExtractedProfile(value: unknown): ExtractedProfile | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>

  // A section that is absent means "not mentioned" (empty). A section that is
  // present with the wrong type is a malformed response and rejects outright.
  const list = (key: string): string[] | null => {
    if (!(key in record)) return []
    const items = record[key]
    if (!Array.isArray(items)) return null
    if (!items.every((item): item is string => typeof item === 'string')) return null
    return items
  }
  const text = (key: string): string | null => {
    if (!(key in record)) return ''
    const item = record[key]
    return typeof item === 'string' ? item : null
  }

  const skills = list('skills')
  const projectInterests = list('project_interests')
  const experienceSummary = text('experience_summary')
  const preferredRoles = list('preferred_roles')
  const hackathonGoal = text('hackathon_goal')
  const teammatePreferences = text('teammate_preferences')
  if (
    skills === null ||
    projectInterests === null ||
    experienceSummary === null ||
    preferredRoles === null ||
    hackathonGoal === null ||
    teammatePreferences === null
  ) {
    return null
  }

  const fields: ProfileFields = {
    skills,
    project_interests: projectInterests,
    experience_summary: experienceSummary,
    preferred_roles: preferredRoles,
    hackathon_goal: hackathonGoal,
    teammate_preferences: teammatePreferences,
  }

  const normalized = normalizeProfileFields(fields)
  if (hasProfileErrors(validateProfileFields(normalized))) return null
  return normalized
}
