import type { Interview, InterviewMessage, ParticipantProfile, ProfileFields } from './types'

/**
 * Pure interview logic: the six approved core questions, transcript ordering,
 * interview state, progress and field validation. No Supabase or network
 * access here, so everything is unit-testable without a server.
 *
 * The interview is a fixed sequence of the six core questions, asked one at a
 * time with no follow-ups. The rules mirror migration 0005, which is the
 * enforcement boundary: the database transition functions reject anything
 * that breaks the sequence. These helpers let the server and UI predict and
 * validate the same rules.
 */

/* ------------------------------------------------------------------ questions */

/** The six approved core questions, in order. Never edit without product approval. */
export const CORE_QUESTIONS: readonly string[] = [
  'What do you do, and what are your strongest skills?',
  'What kind of projects interest you?',
  'What experience do you have building products?',
  'What would you like to contribute to a team?',
  'What would you like to build at this hackathon?',
  'What are you hoping to find in teammates?',
]

export const CORE_QUESTION_COUNT = CORE_QUESTIONS.length

/** The core question (0-based) that offers optional contribution suggestions. */
export const CONTRIBUTION_QUESTION_INDEX = 3

/** Optional, multi-select suggestions shown with the contribution question. */
export const CONTRIBUTION_SUGGESTIONS: readonly string[] = [
  'Frontend development',
  'Backend development',
  'AI and machine learning',
  'Blockchain and smart contracts',
  'Product and strategy',
  'UI/UX design',
  'Research and writing',
  'Marketing and pitching',
  "I'm open to different roles",
  "I'm not sure yet",
]

/**
 * Combines the selected suggestions and the participant's own text into the
 * single answer that is saved (and later read by profile extraction).
 * Suggestions keep their listed order; unknown values are ignored. With no
 * suggestions selected the text is returned unchanged.
 */
export function composeContributionAnswer(selected: readonly string[], text: string): string {
  const chosen = CONTRIBUTION_SUGGESTIONS.filter((suggestion) => selected.includes(suggestion))
  if (chosen.length === 0) return text
  const summary = `Selected: ${chosen.join(', ')}`
  const own = text.trim()
  return own ? `${summary}\n\n${own}` : summary
}

/** Length limits mirroring the check constraints in migration 0005. */
export const ANSWER_MAX_LENGTH = 8000
export const PROFILE_MAX_ITEMS = 10
export const PROFILE_ITEM_MAX_LENGTH = 80
export const PROFILE_TEXT_MAX_LENGTH = 2000

/** The text of a core question (0-based), or null when out of range. */
export function coreQuestionText(coreIndex: number): string | null {
  return CORE_QUESTIONS[coreIndex] ?? null
}

/* ------------------------------------------------------------------ transcript */

/** A copy of the transcript in authoritative order (sequence_number ascending). */
export function sortMessages(messages: readonly InterviewMessage[]): InterviewMessage[] {
  return [...messages].sort((a, b) => a.sequence_number - b.sequence_number)
}

/** The interview's most recent message, or null for an empty transcript. */
export function latestMessage(messages: readonly InterviewMessage[]): InterviewMessage | null {
  let latest: InterviewMessage | null = null
  for (const message of messages) {
    if (!latest || message.sequence_number > latest.sequence_number) latest = message
  }
  return latest
}

/* ------------------------------------------------------------------ state */

export type InterviewPhase =
  /** No interview yet for this membership. */
  | 'not_started'
  /** In progress and the latest message is a question waiting for an answer. */
  | 'awaiting_answer'
  /** In progress and the latest message is an answer: the next question still has to be saved (also the resume state after an interrupted turn). */
  | 'awaiting_question'
  /** All six core questions answered; ready for extraction. */
  | 'completed'

export function interviewPhase(
  interview: Interview | null,
  messages: readonly InterviewMessage[],
): InterviewPhase {
  if (!interview) return 'not_started'
  if (interview.status === 'completed') return 'completed'
  return latestMessage(messages)?.role === 'question' ? 'awaiting_answer' : 'awaiting_question'
}

/** The question the participant must answer next, or null when there is none pending. */
export function pendingQuestion(
  interview: Interview | null,
  messages: readonly InterviewMessage[],
): InterviewMessage | null {
  if (interviewPhase(interview, messages) !== 'awaiting_answer') return null
  return latestMessage(messages)
}

export type InterviewProgress = {
  /** 1-based number of the core question currently in progress (1-6). */
  coreQuestionNumber: number
  coreQuestionCount: number
}

export function progressOf(interview: Interview): InterviewProgress {
  return {
    coreQuestionNumber: interview.current_core_index + 1,
    coreQuestionCount: CORE_QUESTION_COUNT,
  }
}

export type QuestionPosition = { coreIndex: number }

/**
 * The next core question to ask once the pending question has been answered,
 * in the fixed order. Returns null after the sixth core question (the
 * interview should be completed instead) or when the interview is not in
 * progress. Mirrors interview_append_question() with follow_up_index 0.
 */
export function nextQuestionPosition(interview: Interview): QuestionPosition | null {
  if (interview.status !== 'in_progress') return null
  const next = interview.current_core_index + 1
  if (next >= CORE_QUESTION_COUNT) return null
  return { coreIndex: next }
}

/* ------------------------------------------------------------------ validation */

/** Trims an answer before it is saved. */
export function normalizeAnswer(content: string): string {
  return content.trim()
}

/** Returns an error message, or null when the answer is acceptable. */
export function validateAnswer(content: string): string | null {
  const trimmed = normalizeAnswer(content)
  if (!trimmed) return 'Write an answer before continuing.'
  if (content.length > ANSWER_MAX_LENGTH) return `Keep your answer under ${ANSWER_MAX_LENGTH} characters.`
  return null
}

export type ProfileFieldErrors = Partial<Record<keyof ProfileFields, string>>

const PROFILE_ARRAY_LABELS: Record<'skills' | 'project_interests' | 'preferred_roles', string> = {
  skills: 'skills',
  project_interests: 'project interests',
  preferred_roles: 'preferred roles',
}

/**
 * Trims text fields and list items and drops blank list items. Used on both
 * participant edits and extracted drafts before validation or saving, so a
 * blank item never reaches the database validator.
 */
export function normalizeProfileFields(fields: ProfileFields): ProfileFields {
  const cleanList = (items: string[]) =>
    items.map((item) => item.trim()).filter((item) => item.length > 0)
  return {
    skills: cleanList(fields.skills),
    project_interests: cleanList(fields.project_interests),
    experience_summary: fields.experience_summary.trim(),
    preferred_roles: cleanList(fields.preferred_roles),
    hackathon_goal: fields.hackathon_goal.trim(),
    teammate_preferences: fields.teammate_preferences.trim(),
  }
}

/**
 * Mirrors profile_fields_valid() in migration 0005: at most 10 items per list,
 * each item 1-80 characters after trimming (blank items are ignored because
 * normalization drops them), and at most 2000 characters per text field.
 * Empty fields and empty lists are valid: nothing is ever invented to fill
 * a gap.
 */
export function validateProfileFields(fields: ProfileFields): ProfileFieldErrors {
  const errors: ProfileFieldErrors = {}

  for (const key of ['skills', 'project_interests', 'preferred_roles'] as const) {
    const items = fields[key].map((item) => item.trim()).filter((item) => item.length > 0)
    if (items.length > PROFILE_MAX_ITEMS) {
      errors[key] = `Keep ${PROFILE_ARRAY_LABELS[key]} to ${PROFILE_MAX_ITEMS} items or fewer.`
    } else if (items.some((item) => item.length > PROFILE_ITEM_MAX_LENGTH)) {
      errors[key] = `Keep each item under ${PROFILE_ITEM_MAX_LENGTH} characters.`
    }
  }

  for (const key of ['experience_summary', 'hackathon_goal', 'teammate_preferences'] as const) {
    if (fields[key].trim().length > PROFILE_TEXT_MAX_LENGTH) {
      errors[key] = `Keep this under ${PROFILE_TEXT_MAX_LENGTH} characters.`
    }
  }

  return errors
}

export function hasProfileErrors(errors: ProfileFieldErrors): boolean {
  return Object.values(errors).some(Boolean)
}

/** True when every section is empty (the only state that cannot be confirmed). */
export function isProfileBlank(fields: ProfileFields): boolean {
  const normalized = normalizeProfileFields(fields)
  return (
    normalized.skills.length === 0 &&
    normalized.project_interests.length === 0 &&
    normalized.preferred_roles.length === 0 &&
    normalized.experience_summary.length === 0 &&
    normalized.hackathon_goal.length === 0 &&
    normalized.teammate_preferences.length === 0
  )
}

/**
 * Mirrors profile_confirm() in migration 0005: only a completely blank profile
 * is rejected. Any single filled section is enough, and every other section
 * may stay empty — nothing is fabricated to satisfy confirmation.
 */
export function profileConfirmError(fields: ProfileFields): string | null {
  return isProfileBlank(fields)
    ? 'Add at least one detail before confirming your profile.'
    : null
}

/** The six editable fields of a saved profile row. */
export function profileFieldsOf(profile: ParticipantProfile): ProfileFields {
  return {
    skills: profile.skills,
    project_interests: profile.project_interests,
    experience_summary: profile.experience_summary,
    preferred_roles: profile.preferred_roles,
    hackathon_goal: profile.hackathon_goal,
    teammate_preferences: profile.teammate_preferences,
  }
}

/** An empty profile form, used when extraction produced nothing and the participant fills it in manually. */
export const EMPTY_PROFILE_FIELDS: ProfileFields = {
  skills: [],
  project_interests: [],
  experience_summary: '',
  preferred_roles: [],
  hackathon_goal: '',
  teammate_preferences: '',
}
