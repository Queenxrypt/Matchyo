/**
 * Loads matching candidates through the migration 0008 matching_candidates()
 * function, under the participant's own JWT. The database decides who is
 * eligible (same published hackathon, caller is a member with a confirmed
 * profile, other members' confirmed profiles only); this module only maps
 * and defensively validates the rows.
 */

import type { MatchingCandidateRow } from '../../src/lib/database.types.js'
import type { MatchCandidate } from '../../src/matching/types.js'
import type { UserClient } from '../session.js'

export type CandidatesResult =
  | { ok: true; candidates: MatchCandidate[] }
  | { ok: false; code: string | null }

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

/** Maps one row, or null when it doesn't have the expected shape (never trusted blindly). */
export function candidateFromRow(row: unknown): MatchCandidate | null {
  if (typeof row !== 'object' || row === null) return null
  const r = row as Partial<Record<keyof MatchingCandidateRow, unknown>>
  if (typeof r.profile_id !== 'string' || !r.profile_id) return null
  if (r.display_name !== null && r.display_name !== undefined && typeof r.display_name !== 'string') return null
  if (!isStringArray(r.skills) || !isStringArray(r.project_interests) || !isStringArray(r.preferred_roles)) {
    return null
  }
  if (
    typeof r.experience_summary !== 'string' ||
    typeof r.hackathon_goal !== 'string' ||
    typeof r.teammate_preferences !== 'string'
  ) {
    return null
  }
  return {
    profileId: r.profile_id,
    displayName: typeof r.display_name === 'string' ? r.display_name : null,
    skills: r.skills,
    projectInterests: r.project_interests,
    experienceSummary: r.experience_summary,
    preferredRoles: r.preferred_roles,
    hackathonGoal: r.hackathon_goal,
    teammatePreferences: r.teammate_preferences,
  }
}

export async function loadCandidates(client: UserClient, hackathonId: string): Promise<CandidatesResult> {
  const { data, error } = await client.rpc('matching_candidates', { p_hackathon_id: hackathonId })
  if (error) return { ok: false, code: error.code ?? null }
  const rows: unknown[] = Array.isArray(data) ? data : []
  const candidates = rows.map(candidateFromRow).filter((c): c is MatchCandidate => c !== null)
  return { ok: true, candidates }
}
