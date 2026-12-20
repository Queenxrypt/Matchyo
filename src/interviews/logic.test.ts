import { describe, expect, it } from 'vitest'
import {
  ANSWER_MAX_LENGTH,
  CONTRIBUTION_QUESTION_INDEX,
  CONTRIBUTION_SUGGESTIONS,
  CORE_QUESTIONS,
  CORE_QUESTION_COUNT,
  composeContributionAnswer,
  EMPTY_PROFILE_FIELDS,
  PROFILE_ITEM_MAX_LENGTH,
  PROFILE_MAX_ITEMS,
  PROFILE_TEXT_MAX_LENGTH,
  coreQuestionText,
  hasProfileErrors,
  interviewPhase,
  isProfileBlank,
  latestMessage,
  nextQuestionPosition,
  normalizeAnswer,
  normalizeProfileFields,
  pendingQuestion,
  profileConfirmError,
  profileFieldsOf,
  progressOf,
  sortMessages,
  validateAnswer,
  validateProfileFields,
} from './logic'
import type { Interview, InterviewMessage, ProfileFields } from './types'

const interview = (overrides: Partial<Interview> = {}): Interview => ({
  id: 'i1',
  membership_id: 'm1',
  status: 'in_progress',
  current_core_index: 0,
  follow_ups_used: 0,
  started_at: '2026-12-19T10:00:00Z',
  completed_at: null,
  extraction_completed_at: null,
  extraction_claimed_at: null,
  extraction_claim_expires_at: null,
  extraction_claim_token: null,
  extraction_attempts: 0,
  extraction_last_attempt_at: null,
  updated_at: '2026-12-19T10:00:00Z',
  ...overrides,
})

const message = (overrides: Partial<InterviewMessage> = {}): InterviewMessage => ({
  id: 'msg',
  interview_id: 'i1',
  sequence_number: 1,
  role: 'question',
  core_index: 0,
  follow_up_index: 0,
  content: 'A question',
  created_at: '2026-12-19T10:00:00Z',
  ...overrides,
})

const fields = (overrides: Partial<ProfileFields> = {}): ProfileFields => ({
  ...EMPTY_PROFILE_FIELDS,
  ...overrides,
})

describe('core questions', () => {
  it('are exactly the six approved questions, in order', () => {
    expect(CORE_QUESTIONS).toEqual([
      'What do you do, and what are your strongest skills?',
      'What kind of projects interest you?',
      'What experience do you have building products?',
      'What would you like to contribute to a team?',
      'What would you like to build at this hackathon?',
      'What are you hoping to find in teammates?',
    ])
    expect(CORE_QUESTION_COUNT).toBe(6)
  })

  it('resolves a core question by index and rejects out-of-range indices', () => {
    expect(coreQuestionText(0)).toBe(CORE_QUESTIONS[0])
    expect(coreQuestionText(5)).toBe(CORE_QUESTIONS[5])
    expect(coreQuestionText(6)).toBeNull()
    expect(coreQuestionText(-1)).toBeNull()
  })
})

describe('contribution question suggestions', () => {
  it('belong to question 4 and list the approved suggestions', () => {
    expect(CORE_QUESTIONS[CONTRIBUTION_QUESTION_INDEX]).toBe('What would you like to contribute to a team?')
    expect(CONTRIBUTION_SUGGESTIONS).toEqual([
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
    ])
  })

  it('returns the typed text unchanged when no suggestion is selected', () => {
    expect(composeContributionAnswer([], 'I like shipping APIs.')).toBe('I like shipping APIs.')
    expect(composeContributionAnswer([], '')).toBe('')
  })

  it('combines several suggestions, in listed order, with custom text', () => {
    expect(
      composeContributionAnswer(['UI/UX design', 'Frontend development'], '  Mostly React.  '),
    ).toBe('Selected: Frontend development, UI/UX design\n\nMostly React.')
  })

  it('accepts suggestions alone, including "I\'m not sure yet", as a valid answer', () => {
    const answer = composeContributionAnswer(["I'm not sure yet"], '   ')
    expect(answer).toBe("Selected: I'm not sure yet")
    expect(validateAnswer(answer)).toBeNull()
  })

  it('ignores values that are not approved suggestions', () => {
    expect(composeContributionAnswer(['Hacking the mainframe'], 'Text')).toBe('Text')
  })
})

describe('transcript ordering', () => {
  it('sorts by sequence_number, never by timestamp or input order', () => {
    const out = [
      message({ id: 'c', sequence_number: 3, created_at: '2026-12-19T09:00:00Z' }),
      message({ id: 'a', sequence_number: 1, created_at: '2026-12-19T11:00:00Z' }),
      message({ id: 'b', sequence_number: 2 }),
    ]
    expect(sortMessages(out).map((m) => m.id)).toEqual(['a', 'b', 'c'])
    expect(latestMessage(out)?.id).toBe('c')
    expect(latestMessage([])).toBeNull()
  })
})

describe('interview phase and pending question', () => {
  const firstQuestion = message({ id: 'q1', sequence_number: 1, role: 'question' })
  const firstAnswer = message({ id: 'a1', sequence_number: 2, role: 'answer' })

  it('is not_started without an interview', () => {
    expect(interviewPhase(null, [])).toBe('not_started')
    expect(pendingQuestion(null, [])).toBeNull()
  })

  it('is awaiting_answer when the latest message is a question', () => {
    expect(interviewPhase(interview(), [firstQuestion])).toBe('awaiting_answer')
    expect(pendingQuestion(interview(), [firstQuestion])?.id).toBe('q1')
  })

  it('is awaiting_question when the latest message is an answer (the resume state)', () => {
    expect(interviewPhase(interview(), [firstQuestion, firstAnswer])).toBe('awaiting_question')
    expect(pendingQuestion(interview(), [firstQuestion, firstAnswer])).toBeNull()
  })

  it('treats an in-progress interview with no messages as awaiting_question', () => {
    expect(interviewPhase(interview(), [])).toBe('awaiting_question')
  })

  it('is completed once the interview status is completed, whatever the last message is', () => {
    const done = interview({ status: 'completed', completed_at: '2026-12-19T11:00:00Z' })
    expect(interviewPhase(done, [firstQuestion, firstAnswer])).toBe('completed')
    expect(pendingQuestion(done, [firstQuestion])).toBeNull()
  })
})

describe('progress through the fixed question sequence', () => {
  it('reports the 1-based core question number', () => {
    expect(progressOf(interview({ current_core_index: 0 }))).toEqual({
      coreQuestionNumber: 1,
      coreQuestionCount: 6,
    })
    expect(progressOf(interview({ current_core_index: 3 }))).toEqual({
      coreQuestionNumber: 4,
      coreQuestionCount: 6,
    })
  })

  it('walks the six core questions in order and refuses after the last one', () => {
    expect(nextQuestionPosition(interview({ current_core_index: 0 }))).toEqual({ coreIndex: 1 })
    expect(nextQuestionPosition(interview({ current_core_index: 4 }))).toEqual({ coreIndex: 5 })
    // After the sixth core question the interview is completed instead.
    expect(nextQuestionPosition(interview({ current_core_index: 5 }))).toBeNull()
  })

  it('offers no next position for a completed interview', () => {
    expect(nextQuestionPosition(interview({ status: 'completed' }))).toBeNull()
  })
})

describe('answer validation', () => {
  it('rejects blank answers and trims before saving', () => {
    expect(validateAnswer('')).toBe('Write an answer before continuing.')
    expect(validateAnswer('   \n ')).toBe('Write an answer before continuing.')
    expect(normalizeAnswer('  I build web apps.  ')).toBe('I build web apps.')
    expect(validateAnswer('  I build web apps.  ')).toBeNull()
  })

  it('enforces the 8000 character limit', () => {
    expect(validateAnswer('a'.repeat(ANSWER_MAX_LENGTH))).toBeNull()
    expect(validateAnswer('a'.repeat(ANSWER_MAX_LENGTH + 1))).toMatch(/8000/)
  })
})

describe('profile fields', () => {
  it('normalizes by trimming and dropping blank list items', () => {
    const dirty = fields({
      skills: ['  TypeScript ', '', '   ', 'React'],
      project_interests: ['dev tools', '  '],
      preferred_roles: [],
      experience_summary: '  Two years of building.  ',
      hackathon_goal: '  Ship Matchyo. ',
      teammate_preferences: ' ',
    })
    expect(normalizeProfileFields(dirty)).toEqual({
      skills: ['TypeScript', 'React'],
      project_interests: ['dev tools'],
      preferred_roles: [],
      experience_summary: 'Two years of building.',
      hackathon_goal: 'Ship Matchyo.',
      teammate_preferences: '',
    })
  })

  it('accepts empty sections and values at the limits', () => {
    expect(validateProfileFields(EMPTY_PROFILE_FIELDS)).toEqual({})
    expect(hasProfileErrors(validateProfileFields(EMPTY_PROFILE_FIELDS))).toBe(false)

    const atLimits = fields({
      skills: Array.from({ length: PROFILE_MAX_ITEMS }, (_, i) => `skill ${i}`),
      project_interests: ['x'.repeat(PROFILE_ITEM_MAX_LENGTH)],
      preferred_roles: ['frontend'],
      experience_summary: 'e'.repeat(PROFILE_TEXT_MAX_LENGTH),
      hackathon_goal: 'g'.repeat(PROFILE_TEXT_MAX_LENGTH),
      teammate_preferences: 't'.repeat(PROFILE_TEXT_MAX_LENGTH),
    })
    expect(validateProfileFields(atLimits)).toEqual({})
  })

  it('rejects too many items, over-long items and over-long text', () => {
    const tooMany = fields({ skills: Array.from({ length: PROFILE_MAX_ITEMS + 1 }, (_, i) => `skill ${i}`) })
    expect(validateProfileFields(tooMany).skills).toMatch(/10 items or fewer/)

    const longItem = fields({ project_interests: ['x'.repeat(PROFILE_ITEM_MAX_LENGTH + 1)] })
    expect(validateProfileFields(longItem).project_interests).toMatch(/80 characters/)

    const longRole = fields({ preferred_roles: ['r'.repeat(PROFILE_ITEM_MAX_LENGTH + 1)] })
    expect(validateProfileFields(longRole).preferred_roles).toMatch(/80 characters/)

    const longText = fields({ hackathon_goal: 'g'.repeat(PROFILE_TEXT_MAX_LENGTH + 1) })
    expect(validateProfileFields(longText).hackathon_goal).toMatch(/2000 characters/)

    expect(hasProfileErrors(validateProfileFields(longText))).toBe(true)
  })

  it('ignores blank list items when counting (they are dropped on normalize)', () => {
    const withBlanks = fields({ skills: ['', '   ', 'TypeScript'] })
    expect(validateProfileFields(withBlanks)).toEqual({})
  })

  it('treats a profile as blank only when every section is empty', () => {
    expect(isProfileBlank(EMPTY_PROFILE_FIELDS)).toBe(true)
    expect(isProfileBlank(fields({ skills: ['   ', ''] }))).toBe(true)
    expect(isProfileBlank(fields({ skills: ['TypeScript'] }))).toBe(false)
    expect(isProfileBlank(fields({ hackathon_goal: 'Ship Matchyo.' }))).toBe(false)
  })

  it('allows confirmation with any single section filled and rejects a blank profile', () => {
    expect(profileConfirmError(EMPTY_PROFILE_FIELDS)).toBe(
      'Add at least one detail before confirming your profile.',
    )
    expect(profileConfirmError(fields({ teammate_preferences: 'Direct communicators.' }))).toBeNull()
    expect(profileConfirmError(fields({ preferred_roles: ['backend'] }))).toBeNull()
  })

  it('extracts the six editable fields from a saved profile row', () => {
    const profile = {
      id: 'p1',
      membership_id: 'm1',
      interview_id: 'i1',
      status: 'draft' as const,
      skills: ['TypeScript'],
      project_interests: ['dev tools'],
      experience_summary: 'Two years of building.',
      preferred_roles: ['frontend'],
      hackathon_goal: 'Ship Matchyo.',
      teammate_preferences: 'Direct communicators.',
      extracted_at: null,
      edited_at: null,
      confirmed_at: null,
      updated_at: '2026-12-19T10:00:00Z',
    }
    expect(profileFieldsOf(profile)).toEqual({
      skills: ['TypeScript'],
      project_interests: ['dev tools'],
      experience_summary: 'Two years of building.',
      preferred_roles: ['frontend'],
      hackathon_goal: 'Ship Matchyo.',
      teammate_preferences: 'Direct communicators.',
    })
  })
})
