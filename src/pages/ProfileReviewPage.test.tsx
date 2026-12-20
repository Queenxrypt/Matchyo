import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type AuthContextValue } from '../auth/AuthContext'
import { testUser } from '../test/testAuth'
import type { Interview, ParticipantProfile, ProfileFields } from '../interviews/types'
import { ProfileReviewPage } from './ProfileReviewPage'

/**
 * Component tests for the profile review page: generation, manual fallback
 * when AI is unavailable, editing, confirmation, the confirmed view, and
 * error/cooldown handling. The api module is mocked; the backend contract
 * is covered by the server-side tests.
 */

vi.mock('../interviews/api', () => ({
  loadMyInterviewState: vi.fn(),
  extractProfile: vi.fn(),
  saveProfileEdit: vi.fn(),
  confirmMyProfile: vi.fn(),
}))

import { confirmMyProfile, extractProfile, loadMyInterviewState, saveProfileEdit } from '../interviews/api'

const mockLoadState = vi.mocked(loadMyInterviewState)
const mockExtract = vi.mocked(extractProfile)
const mockSave = vi.mocked(saveProfileEdit)
const mockConfirm = vi.mocked(confirmMyProfile)

const interview: Interview = {
  id: 'i1',
  membership_id: 'm1',
  status: 'completed',
  current_core_index: 5,
  follow_ups_used: 0,
  started_at: '2026-12-18T10:00:00Z',
  completed_at: '2026-12-18T12:00:00Z',
  extraction_completed_at: '2026-12-18T12:30:00Z',
  extraction_claimed_at: null,
  extraction_claim_expires_at: null,
  extraction_claim_token: null,
  extraction_attempts: 1,
  extraction_last_attempt_at: '2026-12-18T12:30:00Z',
  updated_at: '2026-12-18T12:30:00Z',
}

const fields: ProfileFields = {
  skills: ['TypeScript', 'React'],
  project_interests: ['developer tools'],
  experience_summary: 'Two years of building.',
  preferred_roles: ['frontend'],
  hackathon_goal: 'Ship Matchyo.',
  teammate_preferences: 'Direct communicators.',
}

const profile = (overrides: Partial<ParticipantProfile> = {}): ParticipantProfile => ({
  id: 'p1',
  membership_id: 'm1',
  interview_id: 'i1',
  status: 'draft',
  skills: fields.skills,
  project_interests: fields.project_interests,
  experience_summary: fields.experience_summary,
  preferred_roles: fields.preferred_roles,
  hackathon_goal: fields.hackathon_goal,
  teammate_preferences: fields.teammate_preferences,
  extracted_at: '2026-12-18T12:30:00Z',
  edited_at: null,
  confirmed_at: null,
  updated_at: '2026-12-18T12:30:00Z',
  ...overrides,
})

const stateOk = (interviewRow: Interview | null, profileRow: ParticipantProfile | null) => ({
  ok: true as const,
  state: {
    hackathon: {
      id: 'h1',
      slug: 'demo-athon',
      name: 'Demo Athon',
      organiser: 'Org',
      description: 'A demo event.',
      starts_at: null,
      ends_at: null,
      registration_deadline: null,
      submission_deadline: null,
      prize_pool: null,
      prizes: null,
      tracks: [],
      required_technologies: [],
      eligibility: null,
      official_url: 'https://example.com',
      timezone: 'UTC',
      status: 'published' as const,
      membership_closed: false,
      created_by: null,
      created_at: '2026-12-18T09:00:00Z',
      updated_at: '2026-12-18T09:00:00Z',
    },
    membershipId: 'm1',
    interview: interviewRow,
    messages: [],
    profile: profileRow,
  },
})

function renderAtSlug() {
  const value: AuthContextValue = {
    status: 'authenticated',
    session: null,
    user: testUser,
    isAdmin: false,
    signIn: async () => ({ ok: true }),
    signUp: async () => ({ ok: true, needsEmailConfirmation: false }),
    signOut: async () => ({ ok: true }),
  }
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={['/hackathons/demo-athon/profile']}>
        <Routes>
          <Route path="/hackathons/:slug/profile" element={<ProfileReviewPage />} />
          <Route path="/hackathons/:slug/interview" element={<p data-testid="interview-page">interview</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockLoadState.mockResolvedValue(stateOk(interview, null))
  mockExtract.mockResolvedValue({ ok: true, data: { profile: profile(), extractionFailed: false, aiAvailable: true } })
  mockSave.mockResolvedValue({ ok: true, data: profile() })
})

describe('ProfileReviewPage', () => {
  it('sends the participant back to the interview when it is not complete', async () => {
    mockLoadState.mockResolvedValue(stateOk(null, null))
    renderAtSlug()
    expect(await screen.findByText(/Finish your interview first/)).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Resume your interview' })
    expect(link.getAttribute('href')).toBe('/hackathons/demo-athon/interview')
    expect(mockExtract).not.toHaveBeenCalled()
  })

  it('generates the profile from a completed interview and shows the editable draft', async () => {
    renderAtSlug()
    // The form appears with the extracted values prefilled.
    expect(await screen.findByDisplayValue('TypeScript')).toBeTruthy()
    expect(screen.getByDisplayValue('React')).toBeTruthy()
    expect(screen.getByDisplayValue('Two years of building.')).toBeTruthy()
    expect(screen.getByText('Draft')).toBeTruthy()
    expect(mockExtract).toHaveBeenCalledWith('demo-athon')
    expect(screen.getByText(/must be confirmed before it can be used/)).toBeTruthy()
  })

  it('explains manual entry when AI extraction failed or was unavailable', async () => {
    mockExtract.mockResolvedValue({
      ok: true,
      data: { profile: profile({ ...fields as Partial<ParticipantProfile> }), extractionFailed: true, aiAvailable: false },
    })
    renderAtSlug()
    expect(await screen.findByText(/AI is unavailable right now/)).toBeTruthy()
    expect(screen.getByText('Entered by you')).toBeTruthy()
    expect(screen.getByText(/At least one detail is needed/)).toBeTruthy()
  })

  it('saves edits through the profile endpoint with normalized fields', async () => {
    renderAtSlug()
    await screen.findByDisplayValue('Ship Matchyo.')
    fireEvent.change(screen.getByRole('textbox', { name: /Goal for this hackathon/i }), {
      target: { value: '  Ship something real.  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith('demo-athon', {
        ...fields,
        hackathon_goal: 'Ship something real.',
      }),
    )
  })

  it('confirms the draft and shows the confirmed view with an edit path', async () => {
    mockConfirm.mockResolvedValue({ ok: true, data: profile({ status: 'confirmed', confirmed_at: '2026-12-18T13:00:00Z' }) })
    renderAtSlug()
    await screen.findByDisplayValue('TypeScript')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm profile' }))
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith('demo-athon'))
    expect(await screen.findByText('Confirmed')).toBeTruthy()
    expect(screen.getByText('TypeScript')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirm profile' })).toBeNull()
    // Reopening returns to the editable form.
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
    expect(await screen.findByDisplayValue('TypeScript')).toBeTruthy()
  })

  it('shows a confirmed profile directly in review mode', async () => {
    mockLoadState.mockResolvedValue(
      stateOk(interview, profile({ status: 'confirmed', confirmed_at: '2026-12-18T13:00:00Z' })),
    )
    renderAtSlug()
    expect(await screen.findByText('Confirmed')).toBeTruthy()
    expect(screen.getByText('TypeScript')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Edit profile' })).toBeTruthy()
    expect(mockExtract).not.toHaveBeenCalled()
  })

  it('shows endpoint errors on confirm', async () => {
    mockConfirm.mockResolvedValue({
      ok: false,
      status: 400,
      message: 'Add at least one detail before confirming your profile.',
    })
    renderAtSlug()
    await screen.findByDisplayValue('TypeScript')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm profile' }))
    expect(await screen.findByText(/Add at least one detail/)).toBeTruthy()
  })

  it('handles extraction cooldowns with a retry', async () => {
    mockExtract
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        message: 'Profile generation was just attempted. Wait a moment and try again.',
      })
      .mockResolvedValue({ ok: true, data: { profile: profile(), extractionFailed: false, aiAvailable: true } })
    renderAtSlug()
    expect(await screen.findByText(/just attempted/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(mockExtract).toHaveBeenCalledTimes(2))
    expect(await screen.findByDisplayValue('TypeScript')).toBeTruthy()
  })

  it('shows the error screen instead of spinning forever when the state load fails', async () => {
    // Regression for the stuck-loading defect: a thrown state load must land
    // on the error screen, where Try again works.
    mockLoadState.mockRejectedValueOnce(new TypeError('fetch failed'))
    mockLoadState.mockResolvedValue(stateOk(interview, null))
    mockExtract.mockResolvedValue({ ok: true, data: { profile: profile(), extractionFailed: false, aiAvailable: true } })
    renderAtSlug()
    expect(await screen.findByRole('alert')).toBeTruthy()
    const retry = screen.getByRole('button', { name: 'Try again' })
    expect((retry as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(retry)
    expect(await screen.findByDisplayValue('TypeScript')).toBeTruthy()
  })
})
