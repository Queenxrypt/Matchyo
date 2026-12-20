/**
 * Test-only helpers for the api/ endpoint unit tests: a minimal chainable
 * fake of the user-scoped Supabase client. Not imported by any endpoint, so
 * it is never bundled into a deployed function.
 */

import { vi } from 'vitest'
import type { UserClient } from './session'

export type TableResult = { rows?: unknown[]; row?: unknown; error?: unknown }

/** A single result reused for every call, or a queue consumed in call order (last one repeats). */
export type TableSpec = TableResult | TableResult[]

export type RpcReply = { data?: unknown; error?: unknown }
export type RpcImpl = (fn: string, args: Record<string, unknown>) => Promise<RpcReply>

export function makeFakeClient(tables: Record<string, TableSpec> = {}, rpcImpl?: RpcImpl) {
  const queues: Record<string, TableResult[]> = {}
  for (const [table, spec] of Object.entries(tables)) {
    queues[table] = Array.isArray(spec) ? [...spec] : [spec]
  }

  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>): Promise<RpcReply> => {
    if (rpcImpl) return rpcImpl(fn, args)
    return { data: null, error: null }
  })

  const from = vi.fn((table: string) => {
    const queue = queues[table] ?? []
    const terminal = () => {
      const spec = queue.length > 1 ? queue.shift()! : (queue[0] ?? { rows: [] })
      if (spec.error) return Promise.resolve({ data: null, error: spec.error })
      if ('row' in spec) return Promise.resolve({ data: spec.row ?? null, error: null })
      return Promise.resolve({ data: spec.rows ?? [], error: null })
    }
    const chain: Record<string, unknown> = {}
    chain.select = vi.fn(() => chain)
    chain.eq = vi.fn(() => chain)
    chain.order = vi.fn(() => chain)
    chain.limit = vi.fn(() => chain)
    chain.maybeSingle = vi.fn(() => terminal())
    chain.single = vi.fn(() => terminal())
    // Real supabase-js builders are thenable, so queries can be awaited
    // without a terminal (resolving to all rows); mirror that here.
    chain.then = (
      onFulfilled?: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => terminal().then(onFulfilled, onRejected)
    return chain
  })

  const client = { from, rpc } as unknown as UserClient
  return { client, from, rpc }
}

/** RPC function names called, in order. */
export function rpcNames(rpc: ReturnType<typeof vi.fn>): string[] {
  return (rpc.mock.calls as Array<[string, Record<string, unknown>]>).map(([fn]) => fn)
}

/** Arguments of the first call to a given RPC function. */
export function rpcArgs(rpc: ReturnType<typeof vi.fn>, fn: string): Record<string, unknown> | undefined {
  const call = (rpc.mock.calls as Array<[string, Record<string, unknown>]>).find(([name]) => name === fn)
  return call?.[1]
}

/** Reads a Response body as a typed value for assertions. */
export async function jsonBody<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}
