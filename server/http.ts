/**
 * Small HTTP helpers shared by the api/ endpoints: JSON responses, bounded
 * body parsing and safe error mapping. Never leaks keys, tokens or internal
 * details — every message here is safe to show a participant.
 */

import type { RpcResult } from '../src/interviews/rpc.js'
import { RPC_CONFLICT, RPC_FORBIDDEN } from '../src/interviews/rpc.js'

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function errorResponse(status: number, message: string, extra?: Record<string, unknown>): Response {
  return jsonResponse(status, { message, ...extra })
}

export type BodyResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; status: number; message: string }

const MAX_BODY_BYTES = 65_536

/** Reads a JSON object body, rejecting oversized or malformed payloads. */
export async function readJsonBody(request: Request): Promise<BodyResult> {
  let raw: string
  try {
    raw = await request.text()
  } catch {
    return { ok: false, status: 400, message: 'That request couldn’t be read. Try again.' }
  }
  if (raw.length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, message: 'That request was too large.' }
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return { ok: false, status: 400, message: 'That request wasn’t understood. Try again.' }
    }
    return { ok: true, value: value as Record<string, unknown> }
  } catch {
    return { ok: false, status: 400, message: 'That request wasn’t understood. Try again.' }
  }
}

/** A required short identifier (hackathon slug). */
export function requireSlug(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const slug = value.trim()
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 80 ? slug : null
}

/** An optional uuid-shaped message id. */
export function optionalUuid(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)
    ? trimmed
    : null
}

/** An optional text answer (length validated by the interview logic limits). */
export function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : null
}

export type HttpFailure = { status: number; message: string }

/** Maps a failed transition-function call to a safe HTTP failure, or null on success. */
export function rpcFailure(result: RpcResult<unknown>): HttpFailure | null {
  if (result.ok) return null
  if (result.code === RPC_FORBIDDEN) {
    return { status: 404, message: 'Your interview couldn’t be found. Refresh the page and try again.' }
  }
  if (result.code === RPC_CONFLICT) {
    return {
      status: 409,
      message: 'That didn’t work because your information changed. Refresh the page and try again.',
    }
  }
  return { status: 500, message: 'Something went wrong. Please try again.' }
}
