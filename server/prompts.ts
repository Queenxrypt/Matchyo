/**
 * Prompt construction for the two Fireworks calls in the interview flow.
 *
 * Fireworks' structured-output docs recommend including the JSON schema in the
 * prompt as well as in response_format, so both system prompts embed it.
 * Hackathon context grounds the model in the event the participant is
 * building for.
 */

import { formatDateRange } from '../src/hackathons/logic.js'
import type { Hackathon } from '../src/hackathons/types.js'
import type { InterviewMessage } from '../src/interviews/types.js'
import type { LlmMessage } from './fireworks.js'
import { FOLLOW_UP_DECISION_SCHEMA, PROFILE_EXTRACTION_SCHEMA } from './schemas.js'

/** Keeps prompt size bounded: recent turns only, each capped. */
const MAX_PROMPT_MESSAGES = 12
const MAX_PROMPT_CONTENT_CHARS = 1500
const MAX_TRANSCRIPT_CHARS = 30_000

/** Short, factual context about the hackathon being interviewed for. */
export function hackathonContext(hackathon: Hackathon | null): string {
  if (!hackathon) return 'The hackathon’s details are unavailable right now.'
  const lines = [`Event: ${hackathon.name} (run by ${hackathon.organiser}).`]
  const dates = formatDateRange(hackathon.starts_at, hackathon.ends_at, hackathon.timezone ?? undefined)
  if (dates) lines.push(`Dates: ${dates}.`)
  if (hackathon.description) lines.push(`About: ${hackathon.description.slice(0, 400)}`)
  if (hackathon.tracks.length > 0) lines.push(`Tracks: ${hackathon.tracks.join(', ')}.`)
  if (hackathon.required_technologies.length > 0) {
    lines.push(`Required technologies: ${hackathon.required_technologies.join(', ')}.`)
  }
  return lines.join(' ')
}

/** The transcript as alternating assistant (interviewer) / user (participant) turns. */
export function transcriptForModel(messages: readonly InterviewMessage[]): LlmMessage[] {
  return messages.slice(-MAX_PROMPT_MESSAGES).map((message) => ({
    role: message.role === 'question' ? ('assistant' as const) : ('user' as const),
    content: message.content.slice(0, MAX_PROMPT_CONTENT_CHARS),
  }))
}

/** The transcript as flat labelled text, for the one-shot extraction prompt. */
export function transcriptText(messages: readonly InterviewMessage[]): string {
  const lines = messages.map(
    (message) =>
      `${message.role === 'question' ? 'Interviewer' : 'Participant'}: ${message.content.slice(0, MAX_PROMPT_CONTENT_CHARS)}`,
  )
  let text = lines.join('\n\n')
  if (text.length > MAX_TRANSCRIPT_CHARS) {
    text = text.slice(text.length - MAX_TRANSCRIPT_CHARS)
  }
  return text
}

export function followUpSystemPrompt(hackathon: Hackathon | null): string {
  return [
    'You are the interviewer in a structured interview that builds a hackathon teammate profile.',
    'The participant has just answered one question. Decide whether ONE short follow-up question is needed before moving on.',
    'Ask a follow-up only when the answer is genuinely too vague or incomplete to build a useful matching profile from (skills, project interests, building experience, preferred team role, hackathon goals, teammate preferences).',
    'If the answer is already clear enough, do not ask anything: move on. Never pad the interview with unnecessary questions.',
    'A follow-up must be one short, specific, plain-text question about what was left unclear. Never introduce new topics.',
    hackathonContext(hackathon),
    'Reply with JSON only, matching this schema exactly:',
    JSON.stringify(FOLLOW_UP_DECISION_SCHEMA.schema),
  ].join('\n\n')
}

export function extractionSystemPrompt(hackathon: Hackathon | null): string {
  return [
    'You extract a structured participant profile from a completed interview transcript.',
    'Extract ONLY information the participant actually said. Never invent skills, interests, experience, roles, goals or preferences.',
    'When something was not mentioned or is too vague to state, use an empty list or empty string for that field. Empty is correct; fabrication is not.',
    'Keep list items short (a few words each) and use the participant’s own wording where possible. At most 10 items per list.',
    hackathonContext(hackathon),
    'Reply with JSON only, matching this schema exactly:',
    JSON.stringify(PROFILE_EXTRACTION_SCHEMA.schema),
  ].join('\n\n')
}
