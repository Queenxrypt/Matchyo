import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type AuthContextValue } from '../auth/AuthContext'
import { testUser } from '../test/testAuth'
import { InterviewPage } from './InterviewPage'

/**
 * Component tests for the interview page: one question at a time, resume,
 * retry-after-saved-answer, completion navigation, AI-unavailable and error
 * states. The api module is mocked; the backend contract is covered by the
 * server-side tests.
 */

vi.mock('../interviews/api', () => ({
  interviewTurn: vi.fn(),
}))

import { interviewTurn } from '../interviews/api'

const mockTurn = vi.mocked(interviewTurn)

const turnResponse = {
  status: 'in_progress' as const,
  currentCoreIndex: 0,
  followUpsUsed: 0,
  coreQuestionCount: 6,
  requiresRetry: false,
  followUpsAvailable: true,
  messages: [
    {
      id: 'q1',
      role: 'question' as const,
      coreIndex: 0,
      followUpIndex: 0,
      content: 'What do you do, and what are your strongest skills?',
      sequenceNumber: 1,
      createdAt: '2026-12-19T10:00:00Z',
    },
  ],
}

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
      <MemoryRouter initialEntries={['/hackathons/demo-athon/interview']}>
        <Routes>
          <Route path="/hackathons/:slug/interview" element={<InterviewPage />} />
          <Route path="/hackathons/:slug/profile" element={<p data-testid="profile-page">profile</p>} />
          <Route path="/hackathons/:slug" element={<p data-testid="detail-page">detail</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockTurn.mockResolvedValue({ ok: true, data: turnResponse })
})

describe('InterviewPage', () => {
  it('starts or resumes the interview and shows one question with progress', async () => {
    renderAtSlug()
    expect(await screen.findByText('What do you do, and what are your strongest skills?')).toBeTruthy()
    expect(mockTurn).toHaveBeenCalledWith('demo-athon', null, null)
    expect(screen.getByText(/Core question 1 of 6/)).toBeTruthy()
    expect(screen.getByRole('progressbar')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send answer' })).toBeTruthy()
  })

  it('sends the pending question id with the trimmed answer', async () => {
    renderAtSlug()
    await screen.findByRole('button', { name: 'Send answer' })
    fireEvent.change(screen.getByRole('textbox', { name: /Your answer/i }), {
      target: { value: '  I build interfaces.  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() =>
      expect(mockTurn).toHaveBeenCalledWith('demo-athon', 'q1', 'I build interfaces.'),
    )
  })

  it('rejects a blank answer without calling the server again', async () => {
    renderAtSlug()
    await screen.findByRole('button', { name: 'Send answer' })
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(await screen.findByText(/Write an answer before continuing/)).toBeTruthy()
    expect(mockTurn).toHaveBeenCalledTimes(1)
  })

  it('keeps the saved answer and offers Continue when the next question could not be generated', async () => {
    mockTurn.mockResolvedValue({
      ok: true,
      data: {
        ...turnResponse,
        requiresRetry: true,
        messages: [
          ...turnResponse.messages,
          {
            id: 'a1',
            role: 'answer' as const,
            coreIndex: 0,
            followUpIndex: 0,
            content: 'I build interfaces.',
            sequenceNumber: 2,
            createdAt: '2026-12-19T10:01:00Z',
          },
        ],
      },
    })
    renderAtSlug()
    expect(await screen.findByText(/Your answer is saved, but the next question couldn’t be generated/)).toBeTruthy()
    expect(screen.getByText('I build interfaces.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: /Your answer/i })).toBeNull()
  })

  it('navigates to the profile page when the interview completes', async () => {
    mockTurn.mockResolvedValue({
      ok: true,
      data: { ...turnResponse, status: 'completed' as const },
    })
    renderAtSlug()
    expect(await screen.findByTestId('profile-page')).toBeTruthy()
  })

  it('shows server errors with a way back and a retry', async () => {
    mockTurn.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Join this hackathon on Matchyo before starting your interview.',
    })
    renderAtSlug()
    expect(await screen.findByText(/Join this hackathon on Matchyo/)).toBeTruthy()
    const back = screen.getByRole('link', { name: 'Back to the hackathon' })
    expect(back.getAttribute('href')).toBe('/hackathons/demo-athon')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(mockTurn).toHaveBeenCalledTimes(2))
  })

  it('recovers when a request fails unexpectedly and Try again is clicked', async () => {
    // Regression for the production symptom: an unexpected failure stranded
    // the busy flag, so the error screen's Try again did nothing.
    mockTurn.mockRejectedValueOnce(new TypeError('fetch failed'))
    mockTurn.mockResolvedValue({ ok: true, data: turnResponse })
    renderAtSlug()
    expect(await screen.findByRole('alert')).toBeTruthy()
    const retry = screen.getByRole('button', { name: 'Try again' })
    expect((retry as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(retry)
    expect(
      await screen.findByText('What do you do, and what are your strongest skills?'),
    ).toBeTruthy()
    expect(mockTurn).toHaveBeenCalledTimes(2)
  })

  it('explains when AI follow-ups are unavailable', async () => {
    mockTurn.mockResolvedValue({
      ok: true,
      data: { ...turnResponse, followUpsAvailable: false },
    })
    renderAtSlug()
    expect(
      await screen.findByText(/AI follow-ups are unavailable right now/),
    ).toBeTruthy()
  })
})
