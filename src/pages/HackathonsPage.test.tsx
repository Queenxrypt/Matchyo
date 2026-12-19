import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithAuth } from '../test/testAuth'
import type { Hackathon } from '../hackathons/types'
import { HackathonsPage } from './HackathonsPage'

vi.mock('../hackathons/api', () => ({
  listPublishedHackathons: vi.fn(),
}))

import { listPublishedHackathons } from '../hackathons/api'

const mockList = vi.mocked(listPublishedHackathons)

const hackathon: Hackathon = {
  id: 'h1',
  slug: 'test-hackathon',
  name: 'Test Hackathon',
  description: 'A hackathon for tests.',
  organiser: 'Test Org',
  starts_at: '2027-01-10T00:00:00Z',
  ends_at: '2027-01-17T23:59:59Z',
  registration_deadline: null,
  submission_deadline: '2027-01-17T23:59:59Z',
  prize_pool: null,
  prizes: null,
  tracks: [],
  required_technologies: [],
  eligibility: null,
  official_url: 'https://example.com/athon',
  timezone: 'UTC',
  status: 'published',
  membership_closed: false,
  created_by: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('HackathonsPage', () => {
  it('shows a loading state, then the published listings', async () => {
    mockList.mockResolvedValue([hackathon])
    renderWithAuth(<HackathonsPage />)
    expect(screen.getByText(/Loading hackathons/)).toBeTruthy()
    expect(await screen.findByRole('link', { name: /Test Hackathon/i })).toBeTruthy()
    expect(mockList).toHaveBeenCalledTimes(1)
  })

  it('shows an empty state when nothing is published', async () => {
    mockList.mockResolvedValue([])
    renderWithAuth(<HackathonsPage />)
    expect(await screen.findByText(/No hackathons are listed yet/)).toBeTruthy()
  })

  it('shows an error state with a retry that reloads', async () => {
    mockList.mockRejectedValueOnce(new Error('boom'))
    mockList.mockResolvedValueOnce([hackathon])
    renderWithAuth(<HackathonsPage />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    screen.getByRole('button', { name: 'Try again' }).click()
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('link', { name: /Test Hackathon/i })).toBeTruthy()
  })

  it('links signed-in users to My hackathons', () => {
    mockList.mockResolvedValue([])
    renderWithAuth(<HackathonsPage />)
    expect(screen.getByRole('link', { name: 'My hackathons' })).toBeTruthy()
  })

  it('hides the My hackathons link when signed out', () => {
    mockList.mockResolvedValue([])
    renderWithAuth(<HackathonsPage />, { status: 'unauthenticated', user: null })
    expect(screen.queryByRole('link', { name: 'My hackathons' })).toBeNull()
  })
})
