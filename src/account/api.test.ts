import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The account API talks only to public.profiles, the caller's own row (RLS).
 * A small fake records each query so the tests can check the table, filter,
 * column and value used.
 */

const db = vi.hoisted(() => ({
  row: null as { display_name: string | null } | null,
  readError: null as unknown,
  updateRows: [{ display_name: 'x' }] as unknown[] | null,
  updateError: null as unknown,
  updateThrows: false,
  calls: [] as Array<{ table: string; op: string; value?: unknown; eq?: [string, unknown] }>,
}))

vi.mock('../lib/supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: (column: string, value: unknown) => ({
          maybeSingle: async () => {
            db.calls.push({ table, op: 'select', eq: [column, value] })
            return { data: db.row, error: db.readError }
          },
        }),
      }),
      update: (value: unknown) => ({
        eq: (column: string, id: unknown) => ({
          select: async () => {
            db.calls.push({ table, op: 'update', value, eq: [column, id] })
            if (db.updateThrows) throw new TypeError('network')
            return { data: db.updateRows, error: db.updateError }
          },
        }),
      }),
    }),
  }),
}))

import { ensureMyDisplayName, fetchMyDisplayName, saveMyDisplayName } from './api'

beforeEach(() => {
  db.row = null
  db.readError = null
  db.updateRows = [{ display_name: 'x' }]
  db.updateError = null
  db.updateThrows = false
  db.calls = []
})

const updates = () => db.calls.filter((c) => c.op === 'update')

describe('fetchMyDisplayName', () => {
  it('reads display_name from the caller’s own profiles row', async () => {
    db.row = { display_name: 'Ada' }
    await expect(fetchMyDisplayName('u1')).resolves.toBe('Ada')
    expect(db.calls).toEqual([{ table: 'profiles', op: 'select', eq: ['id', 'u1'] }])
  })

  it('treats a missing or blank name as no name', async () => {
    await expect(fetchMyDisplayName('u1')).resolves.toBeNull()
    db.row = { display_name: '   ' }
    await expect(fetchMyDisplayName('u1')).resolves.toBeNull()
  })

  it('throws when the read fails', async () => {
    db.readError = { code: 'XX000' }
    await expect(fetchMyDisplayName('u1')).rejects.toBeTruthy()
  })
})

describe('saveMyDisplayName', () => {
  it('saves the normalised name to the caller’s own row', async () => {
    await expect(saveMyDisplayName('u1', '  Ada   Lovelace ')).resolves.toEqual({ ok: true, displayName: 'Ada Lovelace' })
    expect(updates()).toEqual([{ table: 'profiles', op: 'update', value: { display_name: 'Ada Lovelace' }, eq: ['id', 'u1'] }])
  })

  it('rejects an invalid name without touching the database', async () => {
    await expect(saveMyDisplayName('u1', 'ada@example.com')).resolves.toEqual({
      ok: false,
      message: 'Use a name, not an email address.',
    })
    await expect(saveMyDisplayName('u1', '  ')).resolves.toMatchObject({ ok: false })
    expect(updates()).toEqual([])
  })

  it('reports failure when no row was updated (RLS or missing profile)', async () => {
    db.updateRows = []
    await expect(saveMyDisplayName('u1', 'Ada')).resolves.toEqual({
      ok: false,
      message: 'Couldn’t save your display name. Please try again.',
    })
  })

  it('reports failure on a database error or a network exception, never throwing', async () => {
    db.updateError = { code: '42501' }
    await expect(saveMyDisplayName('u1', 'Ada')).resolves.toMatchObject({ ok: false })
    db.updateError = null
    db.updateThrows = true
    await expect(saveMyDisplayName('u1', 'Ada')).resolves.toMatchObject({ ok: false })
  })
})

describe('ensureMyDisplayName (sign-in safety net)', () => {
  it('keeps an existing name and writes nothing', async () => {
    db.row = { display_name: 'Ada' }
    await expect(ensureMyDisplayName({ id: 'u1', user_metadata: { display_name: 'Other' } })).resolves.toBe('Ada')
    expect(updates()).toEqual([])
  })

  it('saves the sign-up name when the profile has none', async () => {
    await expect(ensureMyDisplayName({ id: 'u1', user_metadata: { display_name: ' Ada ' } })).resolves.toBe('Ada')
    expect(updates()).toEqual([{ table: 'profiles', op: 'update', value: { display_name: 'Ada' }, eq: ['id', 'u1'] }])
  })

  it('returns null for an existing account with no sign-up name (the dashboard asks for one)', async () => {
    await expect(ensureMyDisplayName({ id: 'u1', user_metadata: {} })).resolves.toBeNull()
    expect(updates()).toEqual([])
  })

  it('never saves an email address from metadata', async () => {
    await expect(ensureMyDisplayName({ id: 'u1', user_metadata: { display_name: 'ada@example.com' } })).resolves.toBeNull()
    expect(updates()).toEqual([])
  })

  it('returns null when the safety-net save fails', async () => {
    db.updateRows = []
    await expect(ensureMyDisplayName({ id: 'u1', user_metadata: { display_name: 'Ada' } })).resolves.toBeNull()
  })
})
