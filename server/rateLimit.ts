/**
 * Best-effort per-user rate limiting for the AI endpoints.
 *
 * Vercel functions run on many instances, so this in-memory window is a
 * guard rail, not a hard limit. The real bounds are structural: the database
 * state machine allows at most 36 messages (18 questions + 18 answers) per
 * interview, so a single participant cannot generate unbounded AI traffic
 * through the interview flow.
 */

const WINDOW_MS = 60_000
const MAX_REQUESTS_PER_WINDOW = 30
const MAX_TRACKED_USERS = 5_000

const buckets = new Map<string, number[]>()

/** True when the key is under the limit; records the request either way. */
export function allowRequest(key: string, now: number = Date.now()): boolean {
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < WINDOW_MS)
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    buckets.set(key, recent)
    return false
  }
  recent.push(now)
  buckets.set(key, recent)

  if (buckets.size > MAX_TRACKED_USERS) {
    for (const [storedKey, times] of buckets) {
      if (times.every((time) => now - time >= WINDOW_MS)) buckets.delete(storedKey)
    }
  }
  return true
}
