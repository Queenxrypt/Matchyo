import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Unit tests for updateHackathon's result handling, with the Supabase client
 * mocked as a chainable query builder. Live access rules are covered by
 * hackathons.integration.test.ts (npm run test:integration).
 */

const fake = vi.hoisted(() => ({
  insert: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  select: vi.fn(),
  single: vi.fn(),
  maybeSingle: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  getSupabase: () => ({
    from: () => fake,
  }),
}))

import { createHackathon, joinHackathon, updateHackathon } from './api'

const duplicateKey = {
  code: '23505',
  message: 'duplicate key value violates unique constraint "hackathons_slug_key"',
}

describe('updateHackathon', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fake.update.mockImplementation(() => fake)
    fake.eq.mockImplementation(() => fake)
    fake.select.mockImplementation(() => fake)
  })

  it('returns success when the update affects one row', async () => {
    fake.maybeSingle.mockResolvedValue({ data: { id: 'h1' }, error: null })
    await expect(updateHackathon('h1', { name: 'Renamed' })).resolves.toEqual({ ok: true })
    expect(fake.update).toHaveBeenCalledWith({ name: 'Renamed' })
    expect(fake.eq).toHaveBeenCalledWith('id', 'h1')
    expect(fake.select).toHaveBeenCalledWith('id')
  })

  it('returns an explicit failure when the update affects zero rows', async () => {
    // RLS filtered the row out (or it no longer exists): no error, but no row.
    fake.maybeSingle.mockResolvedValue({ data: null, error: null })
    const result = await updateHackathon('h1', { name: 'Renamed' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(typeof result.message).toBe('string')
      expect(result.message.length).toBeGreaterThan(0)
    }
  })

  it('maps Supabase errors to a safe message', async () => {
    fake.maybeSingle.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied for table hackathons' },
    })
    await expect(updateHackathon('h1', { name: 'Renamed' })).resolves.toEqual({
      ok: false,
      message: 'You’re not allowed to do that.',
    })
  })

  it('reports a duplicate slug as a slug conflict, not a join error', async () => {
    fake.maybeSingle.mockResolvedValue({ data: null, error: duplicateKey })
    await expect(updateHackathon('h1', { slug: 'taken' })).resolves.toEqual({
      ok: false,
      message: 'That URL slug is already in use.',
    })
  })
})

describe('createHackathon', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reports a duplicate slug as a slug conflict, not a join error', async () => {
    fake.insert.mockResolvedValue({ error: duplicateKey })
    await expect(
      createHackathon(
        {
          name: 'Taken',
          slug: 'taken',
          description: 'A listing.',
          organiser: 'Org',
          official_url: 'https://example.com',
        },
        'admin-1',
      ),
    ).resolves.toEqual({
      ok: false,
      message: 'That URL slug is already in use.',
    })
  })
})

describe('joinHackathon', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fake.insert.mockImplementation(() => fake)
    fake.select.mockImplementation(() => fake)
  })

  it('keeps the duplicate-membership message for participants', async () => {
    fake.single.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    })
    await expect(joinHackathon('h1', 'u1')).resolves.toEqual({
      ok: false,
      message: 'You’ve already joined this hackathon.',
    })
  })
})
