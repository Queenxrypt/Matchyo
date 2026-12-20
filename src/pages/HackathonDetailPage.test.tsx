import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type AuthContextValue } from '../auth/AuthContext'
import { testUser } from '../test/testAuth'
import type { Hackathon, HackathonMembership } from '../hackathons/types'
import { HackathonDetailPage } from './HackathonDetailPage'

vi.mock('../hackathons/api', () => ({
  getHackathonBySlug: vi.fn(),
  getMyMembership: vi.fn(),
  joinHackathon: vi.fn(),
}))

vi.mock('../interviews/api', () => ({
  loadMyInterviewByMembership: vi.fn(),
}))

import { getHackathonBySlug, getMyMembership, joinHackathon } from '../hackathons/api'
import { loadMyInterviewByMembership } from '../interviews/api'

const mockGet = vi.mocked(getHackathonBySlug)
const mockMembership = vi.mocked(getMyMembership)
const mockJoin = vi.mocked(joinHackathon)
const mockInterviewState = vi.mocked(loadMyInterviewByMembership)

const hackathon: Hackathon = {
  id: 'h1',
  slug: 'test-hackathon',
  name: 'Test Hackathon',
  description: 'A hackathon for tests.',
  organiser: 'Test Org',
  starts_at: '2027-01-10T00:00:00Z',
  ends_at: '2027-01-17T23:59:59Z',
  registration_deadline: '2026-12-20T23:59:59Z',
  submission_deadline: '2027-01-17T23:59:59Z',
  prize_pool: 'Up to USD 10,000',
  prizes: [
    { place: '1st place', reward: 'USD 5,000' },
    { place: '2nd place', reward: 'USD 2,000' },
  ],
  tracks: ['Indie', 'Startup'],
  required_technologies: ['Fireworks Nexus'],
  eligibility: 'Open to all builders.',
  official_url: 'https://example.com/athon',
  timezone: 'Africa/Lagos',
  status: 'published',
  membership_closed: false,
  created_by: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

const membership: HackathonMembership = {
  id: 'm1',
  hackathon_id: 'h1',
  user_id: 'u1',
  joined_at: '2026-12-15T09:00:00Z',
}

function renderAtSlug(options: { status?: AuthContextValue['status']; user?: typeof testUser | null } = {}) {
  const { status = 'authenticated', user = testUser } = options
  const value: AuthContextValue = {
    status,
    session: null,
    user,
    isAdmin: false,
    signIn: async () => ({ ok: true }),
    signUp: async () => ({ ok: true, needsEmailConfirmation: false }),
    signOut: async () => ({ ok: true }),
  }
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={['/hackathons/test-hackathon']}>
        <Routes>
          <Route path="/hackathons/:slug" element={<HackathonDetailPage />} />
          <Route path="/login" element={<p>login screen</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockMembership.mockResolvedValue(null)
  mockInterviewState.mockResolvedValue({ interview: null, profile: null })
  mockGet.mockResolvedValue(hackathon)
})

describe('HackathonDetailPage', () => {
  it('shows the listing details, separate deadlines and the official link', async () => {
    renderAtSlug()
    expect(await screen.findByRole('heading', { name: 'Test Hackathon' })).toBeTruthy()
    expect(screen.getByText('Test Org')).toBeTruthy()
    expect(screen.getByText('Up to USD 10,000')).toBeTruthy()
    expect(screen.getByText('Open to all builders.')).toBeTruthy()
    expect(screen.getByText('1st place')).toBeTruthy()
    expect(screen.getByText('USD 5,000')).toBeTruthy()
    // Deadlines shown in the organiser's zone.
    expect(screen.getByText(/Applications close/)).toBeTruthy()
    expect(screen.getByText(/Submissions close/).textContent).not.toBe('')
    const official = screen.getByRole('link', { name: /Official hackathon page/ })
    expect(official.getAttribute('href')).toBe('https://example.com/athon')
    expect(official.getAttribute('rel')).toContain('noopener')
    // The registration disclaimer is always visible.
    expect(screen.getByText(/does not register you with the organiser/i)).toBeTruthy()
  })

  it('renders prize rows with duplicate place labels without key warnings', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGet.mockResolvedValue({
      ...hackathon,
      prizes: [
        { place: 'Winner', reward: 'USD 5,000' },
        { place: 'Winner', reward: 'USD 3,000' },
      ],
    })
    renderAtSlug()
    await screen.findByRole('heading', { name: 'Test Hackathon' })
    expect(screen.getAllByText('Winner')).toHaveLength(2)
    expect(screen.getByText('USD 3,000')).toBeTruthy()
    const keyWarnings = errorSpy.mock.calls.filter((args) => args.some((arg) => /same key|unique "key"/.test(String(arg))))
    expect(keyWarnings).toHaveLength(0)
    errorSpy.mockRestore()
  })

  it('shows a not-found state for unknown slugs', async () => {
    mockGet.mockResolvedValue(null)
    renderAtSlug()
    expect(await screen.findByRole('heading', { name: /Hackathon not found/i })).toBeTruthy()
  })

  it('shows an error state with retry', async () => {
    mockGet.mockRejectedValue(new TypeError('Failed to fetch'))
    renderAtSlug()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('asks signed-out visitors to log in, keeping the return path', async () => {
    mockGet.mockResolvedValue(hackathon)
    renderAtSlug({ status: 'unauthenticated', user: null })
    await screen.findByRole('heading', { name: 'Test Hackathon' })
    expect(screen.getByText(/Sign in to join/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Join hackathon' })).toBeNull()
  })

  it('joins on request and confirms membership', async () => {
    mockJoin.mockResolvedValue({ ok: true, membership })
    renderAtSlug()
    await screen.findByRole('heading', { name: 'Test Hackathon' })
    fireEvent.click(screen.getByRole('button', { name: 'Join hackathon' }))
    await waitFor(() => expect(mockJoin).toHaveBeenCalledWith('h1', 'u1'))
    expect(await screen.findByText(/teammates can find you/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Join hackathon' })).toBeNull()
  })

  it('keeps the joined state when the initial membership check resolves late', async () => {
    let resolveMembership: (value: null) => void = () => {}
    mockMembership.mockReturnValue(
      new Promise((resolve) => {
        resolveMembership = resolve
      }),
    )
    mockJoin.mockResolvedValue({ ok: true, membership })
    renderAtSlug()
    await screen.findByRole('heading', { name: 'Test Hackathon' })
    fireEvent.click(screen.getByRole('button', { name: 'Join hackathon' }))
    expect(await screen.findByText(/teammates can find you/)).toBeTruthy()
    // The mount-time lookup answers "no membership" after the join finished; it must not undo it.
    await act(async () => resolveMembership(null))
    expect(screen.queryByRole('button', { name: 'Join hackathon' })).toBeNull()
  })

  it('shows a friendly error for duplicate joins', async () => {
    mockJoin.mockResolvedValue({ ok: false, message: 'You’ve already joined this hackathon.' })
    renderAtSlug()
    await screen.findByRole('heading', { name: 'Test Hackathon' })
    fireEvent.click(screen.getByRole('button', { name: 'Join hackathon' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/already joined/)
  })

  it('shows the joined state for existing members instead of the join button', async () => {
    mockMembership.mockResolvedValue(membership)
    renderAtSlug()
    expect(await screen.findByText(/You’ve joined this hackathon on/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Join hackathon' })).toBeNull()
  })

  it('offers members the interview next step, then profile review once the interview is done', async () => {
    mockMembership.mockResolvedValue(membership)
    renderAtSlug()
    const start = await screen.findByRole('link', { name: 'Start your interview' })
    expect(start.getAttribute('href')).toBe('/hackathons/test-hackathon/interview')

    const inProgress = {
      interview: {
        id: 'i1',
        membership_id: 'm1',
        status: 'in_progress' as const,
        current_core_index: 3,
        follow_ups_used: 0,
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
    mockInterviewState.mockResolvedValue(inProgress)
    renderAtSlug()
    const resume = await screen.findByRole('link', { name: 'Resume your interview' })
    expect(resume.getAttribute('href')).toBe('/hackathons/test-hackathon/interview')

    mockInterviewState.mockResolvedValue({
      interview: { ...inProgress.interview, status: 'completed' as const, completed_at: '2026-12-18T12:00:00Z' },
      profile: null,
    })
    renderAtSlug()
    const review = await screen.findByRole('link', { name: 'Review your profile' })
    expect(review.getAttribute('href')).toBe('/hackathons/test-hackathon/profile')
    expect(screen.getByText(/Confirm your profile to become eligible/)).toBeTruthy()
  })

  it('offers teammate matching once the member’s profile is confirmed', async () => {
    mockMembership.mockResolvedValue(membership)
    mockInterviewState.mockResolvedValue({
      interview: null,
      profile: {
        id: 'p1',
        membership_id: 'm1',
        interview_id: 'i1',
        status: 'confirmed',
        skills: ['TypeScript'],
        project_interests: [],
        experience_summary: '',
        preferred_roles: [],
        hackathon_goal: '',
        teammate_preferences: '',
        extracted_at: '2026-12-18T12:30:00Z',
        edited_at: null,
        confirmed_at: '2026-12-18T13:00:00Z',
        updated_at: '2026-12-18T13:00:00Z',
      },
    })
    renderAtSlug()
    const find = await screen.findByRole('link', { name: 'Find teammates' })
    expect(find.getAttribute('href')).toBe('/hackathons/test-hackathon/matches')
    expect(screen.getByRole('link', { name: 'View your profile' }).getAttribute('href')).toBe(
      '/hackathons/test-hackathon/profile',
    )
  })

  it('explains when joining is unavailable', async () => {
    mockGet.mockResolvedValue({ ...hackathon, registration_deadline: '2026-12-01T00:00:00Z' })
    renderAtSlug()
    await screen.findByRole('heading', { name: 'Test Hackathon' })
    expect(screen.getByText(/Registration for this hackathon has closed/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Join hackathon' })).toBeNull()
  })

  it('explains when an admin has closed membership', async () => {
    mockGet.mockResolvedValue({ ...hackathon, membership_closed: true })
    renderAtSlug()
    await screen.findByRole('heading', { name: 'Test Hackathon' })
    expect(screen.getByText(/Membership for this hackathon is closed/)).toBeTruthy()
  })
})
