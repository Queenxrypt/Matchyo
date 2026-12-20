import { describe, expect, it } from 'vitest'
import { CORE_QUESTIONS } from '../src/interviews/logic'
import type { InterviewMessage } from '../src/interviews/types'
import { transcriptText } from './prompts'

const message = (overrides: Partial<InterviewMessage>): InterviewMessage => ({
  id: 'm',
  interview_id: 'i1',
  sequence_number: 1,
  role: 'question',
  core_index: 0,
  follow_up_index: 0,
  content: '',
  created_at: '2026-12-20T10:00:00Z',
  ...overrides,
})

describe('transcriptText', () => {
  it('gives profile extraction the question 4 answer, suggestions and own words included', () => {
    const text = transcriptText([
      message({ id: 'q4', sequence_number: 7, role: 'question', core_index: 3, content: CORE_QUESTIONS[3] }),
      message({
        id: 'a4',
        sequence_number: 8,
        role: 'answer',
        core_index: 3,
        content: 'Selected: Backend development, AI and machine learning\n\nI enjoy data pipelines.',
      }),
    ])
    expect(text).toBe(
      'Interviewer: What would you like to contribute to a team?\n\n' +
        'Participant: Selected: Backend development, AI and machine learning\n\nI enjoy data pipelines.',
    )
  })
})
