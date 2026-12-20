import type {
  InterviewMessageRow,
  InterviewRow,
  ParticipantProfileRow,
  ParticipantProfileStatusRow,
} from '../lib/database.types'
import type { Hackathon } from '../hackathons/types'

export type { ParticipantProfileStatusRow }

/** A structured interview for one hackathon membership. */
export type Interview = InterviewRow

/** One question or answer in an interview transcript, in order. */
export type InterviewMessage = InterviewMessageRow

/** The extracted, participant-confirmed profile for one membership. */
export type ParticipantProfile = ParticipantProfileRow

/** The six structured profile sections, as extracted by Fireworks or edited by the participant. */
export type ProfileFields = {
  skills: string[]
  project_interests: string[]
  experience_summary: string
  preferred_roles: string[]
  hackathon_goal: string
  teammate_preferences: string
}

/** Input to profile_upsert_draft (server-side, after extraction). */
export type ProfileDraftInput = ProfileFields & {
  membership_id: string
  interview_id: string
}

/** Input to profile_edit (draft or reopen-to-draft of a confirmed profile). */
export type ProfileEditInput = ProfileFields

/** Admin-only monitoring row: statuses and timestamps, never content. */
export type ParticipantProfileStatus = ParticipantProfileStatusRow

/** Response shape of POST /api/interview/turn (mirrors the server's TurnResponse). */
export type TurnResponse = {
  status: 'in_progress' | 'completed'
  currentCoreIndex: number
  followUpsUsed: number
  coreQuestionCount: number
  requiresRetry: boolean
  followUpsAvailable: boolean
  messages: Array<{
    id: string
    role: 'question' | 'answer'
    coreIndex: number
    followUpIndex: number
    content: string
    sequenceNumber: number
    createdAt: string
  }>
}

/** Response shape of POST /api/interview/extract (mirrors the server's ExtractResponse). */
export type ExtractResponse = {
  profile: ParticipantProfile
  extractionFailed: boolean
  aiAvailable: boolean
}

/** Everything the participant can see about their own interview state for one hackathon slug. */
export type MyInterviewState = {
  hackathon: Hackathon
  membershipId: string
  interview: Interview | null
  messages: InterviewMessage[]
  profile: ParticipantProfile | null
}
