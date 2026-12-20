/**
 * Stage 5 matching types, shared by the server endpoint and the browser.
 * Nothing here carries account data: a candidate is identified only by its
 * profile id and an optional public display name.
 */

/** The six profile fields matching reads (the confirmed matching profile). */
export type MatchingFields = {
  skills: string[]
  projectInterests: string[]
  experienceSummary: string
  preferredRoles: string[]
  hackathonGoal: string
  teammatePreferences: string
}

/** Another participant's confirmed matching profile, as returned by matching_candidates(). */
export type MatchCandidate = MatchingFields & {
  profileId: string
  displayName: string | null
}

export type MatchDimensionKey = 'skills' | 'interests' | 'goal' | 'roles' | 'experience' | 'preferences'

export type DimensionScore = {
  key: MatchDimensionKey
  label: string
  /** Maximum points for this dimension (its weight, out of 100). */
  maxPoints: number
  /** Points earned, rounded to one decimal place for display. */
  points: number
  /** False when either profile lacks the information this dimension needs. */
  available: boolean
  /** One plain-language sentence built only from the two profiles' actual data. */
  explanation: string
}

/**
 * A match as sent to the participant's browser: the candidate, the overall
 * score, match category, reasons and relevant skills — never the internal
 * per-category scoring breakdown.
 */
export type Match = {
  candidate: MatchCandidate
  /** Deterministic compatibility score, an integer from 0 to 100. */
  score: number
  tier: 'strong' | 'good' | 'possible'
  /** Up to three short reasons, strongest first, grounded in profile data. */
  reasons: string[]
  /** The candidate's skills most relevant to you: ones you don't list first, then shared ones. */
  relevantSkills: string[]
}

/**
 * The server-side result of scoring one candidate: a Match plus the internal
 * per-category breakdown. Never sent to the browser; `toPublicMatch()` strips
 * it before the matching endpoint responds.
 */
export type ScoredMatch = Match & {
  /** Per-category points, weights and explanations. Internal to the server. */
  dimensions: DimensionScore[]
}

export type MatchesHackathon = { slug: string; name: string }

/** Response body of POST /api/matching/list. */
export type MatchesResponse =
  | { state: 'ready'; hackathon: MatchesHackathon; matches: Match[] }
  /** The participant must confirm their own profile before matching opens. */
  | { state: 'profile_required'; hackathon: MatchesHackathon; profileStatus: 'missing' | 'draft' }

/** Name shown for a candidate: their display name, or a neutral label derived from the profile id. */
export function candidateName(candidate: Pick<MatchCandidate, 'displayName' | 'profileId'>): string {
  const name = candidate.displayName?.trim()
  if (name) return name
  return `Participant ${candidate.profileId.replace(/-/g, '').slice(0, 4).toUpperCase()}`
}
