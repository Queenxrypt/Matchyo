import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithAuth } from '../test/testAuth'
import type { Hackathon, MyHackathon } from '../hackathons/types'
import { MyHackathonsPage } from './MyHackathonsPage'

vi.mock('../hackathons/api', () => ({
  listMyHackathons: vi.fn(),
}))

import { listMyHackathons } from '../hackathons/api'

const mockList = vi.mocked(listMyHackathons)

const hackathon: Hackathon = {
  id: 'h1',
  slug: 'test-hackathon',
  name: 'Test Hackathon',
  description: 'A hackathon for tests.',
  organiser: 'Test Org',
  starts_at: '2027-01-10T00:00:00Z',
  ends_at: '2027-01-17T23:59:59Z',
  registration_deadline: null,
  submission_deadline: null,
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

const item: MyHackathon = {
  membership: { id: 'm1', hackathon_id: 'h1', joined_at: '2026-12-18T10:00:00Z' },
  hackathon,
  interview: null,
  profile: null,
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MyHackathonsPage', () => {
  it('lists the hackathons the user joined, with joined dates and links', async () => {
    mockList.mockResolvedValue([item])
    renderWithAuth(<MyHackathonsPage />)
    const link = await screen.findByRole('link', { name: /Test Hackathon/i })
    expect(link.getAttribute('href')).toBe('/hackathons/test-hackathon')
    expect(screen.getByText('Joined')).toBeTruthy()
    expect(screen.getByText(/Joined \d{2} \w{3} 2026/)).toBeTruthy()
    expect(mockList).toHaveBeenCalledWith('u1')
  })

  it('shows an empty state linking to discovery', async () => {
    mockList.mockResolvedValue([])
    renderWithAuth(<MyHackathonsPage />)
    expect(await screen.findByText(/haven’t joined any hackathons yet/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Browse hackathons' }).getAttribute('href')).toBe(
      '/hackathons',
    )
  })

  it('shows an error state with retry', async () => {
    mockList.mockRejectedValue(new TypeError('Failed to fetch'))
    renderWithAuth(<MyHackathonsPage />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('offers the next step per membership: start, resume, review or view profile', async () => {
    const started: MyHackathon = {
      ...item,
      interview: {
        id: 'i1',
        membership_id: 'm1',
        status: 'in_progress',
        current_core_index: 2,
        follow_ups_used: 1,
        started_at: '2026-12-18T10:00:00Z',
        completed_at: null,
        extraction_completed_at: null,
        extraction_claimed_at: null,
        extraction_claim_expires_at: null,
        extraction_claim_token: null,
        extraction_attempts: 0,
        extraction_last_attempt_at: null,
        updated_at: '2026-12-18T11:00:00Z',
      },
      profile: null,
    }
    mockList.mockResolvedValue([started])
    renderWithAuth(<MyHackathonsPage />)
    const resume = await screen.findByRole('link', { name: 'Resume interview' })
    expect(resume.getAttribute('href')).toBe('/hackathons/test-hackathon/interview')

    const completed: MyHackathon = { ...started, interview: { ...started.interview!, status: 'completed', completed_at: '2026-12-18T12:00:00Z' } }
    mockList.mockResolvedValue([completed])
    renderWithAuth(<MyHackathonsPage />)
    expect(await screen.findByRole('link', { name: 'Review your profile' })).toBeTruthy()

    const confirmed: MyHackathon = {
      ...completed,
      profile: {
        id: 'p1',
        membership_id: 'm1',
        interview_id: 'i1',
        status: 'confirmed',
        skills: ['TypeScript'],
        project_interests: [],
        experience_summary: 'Two years.',
        preferred_roles: [],
        hackathon_goal: 'Ship it.',
        teammate_preferences: 'Clear writers.',
        extracted_at: '2026-12-18T12:30:00Z',
        edited_at: null,
        confirmed_at: '2026-12-18T13:00:00Z',
        updated_at: '2026-12-18T13:00:00Z',
      },
    }
    mockList.mockResolvedValue([confirmed])
    renderWithAuth(<MyHackathonsPage />)
    // A confirmed profile makes the participant eligible: the next step is matching.
    const find = await screen.findByRole('link', { name: 'Find teammates' })
    expect(find.getAttribute('href')).toBe('/hackathons/test-hackathon/matches')
  })
})
