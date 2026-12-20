import { callApi, type ApiResult } from '../interviews/api'
import type { MatchesResponse } from './types'

/**
 * Browser-side matching API. Recommendations come only from the server
 * endpoint, which reads candidates through the eligibility-enforcing
 * matching_candidates() database function and scores them deterministically.
 * The browser never queries other participants' profiles directly.
 */
export function loadMatches(slug: string): Promise<ApiResult<MatchesResponse>> {
  return callApi<MatchesResponse>('matching/list', { slug })
}
