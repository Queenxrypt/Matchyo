/**
 * Structured server-side diagnostics for Vercel Runtime Logs.
 *
 * One JSON line per event, written with console.warn. Fields are restricted
 * to primitives so objects (requests, rows, messages) cannot be passed in by
 * accident. Callers must only log codes, counts, flags and identifiers of the
 * system itself — never API keys, authorization headers, prompts, participant
 * answers, transcripts, profile fields, user ids or hackathon slugs.
 */

export type LogFields = Record<string, string | number | boolean | null | undefined>

export function logEvent(event: string, fields: LogFields = {}): void {
  const line: Record<string, string | number | boolean | null> = { event }
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) line[key] = value
  }
  console.warn(JSON.stringify(line))
}

/** Error class name only (never the message, which can carry request data). */
export function errorName(error: unknown): string {
  return error instanceof Error && /^[A-Za-z0-9_]{1,64}$/.test(error.name) ? error.name : 'UnknownError'
}
