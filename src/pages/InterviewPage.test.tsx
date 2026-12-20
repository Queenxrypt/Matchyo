import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type AuthContextValue } from '../auth/AuthContext'
import { testUser } from '../test/testAuth'
import { CORE_QUESTIONS } from '../interviews/logic'
import { InterviewPage } from './InterviewPage'

/**
 * Component tests for the fixed six-question interview page: one question at a
 * time in order, answer submission with the pending question id, save/resume,
 * completion navigation, and error handling. The api module is mocked; the
 * backend flow is covered by the server-side tests.
 */

vi.mock('../interviews/api', () => ({
  interviewTurn: vi.fn(),
}))

import { interviewTurn } from '../interviews/api'

const mockTurn = vi.mocked(interviewTurn)

/** A turn response at the given core question (0-based). */
const turnAt = (coreIndex: number, answered: number): {
  status: 'in_progress' | 'completed'
  currentCoreIndex: number
  coreQuestionCount: number
  messages: Array<{ id: string; role: 'question' | 'answer'; coreIndex: number; followUpIndex: number; content: string; sequenceNumber: number; createdAt: string }>
} => {
  const messages = []
  let seq = 0
  for (let core = 0; core < answered; core++) {
    seq += 1
    messages.push({ id: `q${core}`, role: 'question' as const, coreIndex: core, followUpIndex: 0, content: CORE_QUESTIONS[core], sequenceNumber: seq, createdAt: '2026-12-20T10:00:00Z' })
    seq += 1
    messages.push({ id: `a${core}`, role: 'answer' as const, coreIndex: core, followUpIndex: 0, content: `Answer ${core + 1}`, sequenceNumber: seq, createdAt: '2026-12-20T10:01:00Z' })
  }
  if (coreIndex < 6) {
    seq += 1
    messages.push({ id: `q${coreIndex}`, role: 'question' as const, coreIndex, followUpIndex: 0, content: CORE_QUESTIONS[coreIndex], sequenceNumber: seq, createdAt: '2026-12-20T10:02:00Z' })
  }
  return {
    status: 'in_progress',
    currentCoreIndex: coreIndex,
    coreQuestionCount: 6,
    messages,
  }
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
  mockTurn.mockResolvedValue({ ok: true, data: turnAt(0, 0) })
})

describe('InterviewPage', () => {
  it('shows the first core question, one at a time, with progress', async () => {
    renderAtSlug()
    expect(await screen.findByText(CORE_QUESTIONS[0])).toBeTruthy()
    expect(mockTurn).toHaveBeenCalledWith('demo-athon', null, null)
    expect(screen.getByText(/Question 1 of 6/)).toBeTruthy()
    expect(screen.queryByText(CORE_QUESTIONS[1])).toBeNull()
    expect(screen.getByRole('progressbar')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send answer' })).toBeTruthy()
  })

  it('sends the pending question id with the trimmed answer and shows the next question', async () => {
    mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(0, 0) })
    mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(1, 1) })
    renderAtSlug()
    await screen.findByRole('button', { name: 'Send answer' })
    fireEvent.change(screen.getByRole('textbox', { name: /Your answer/i }), {
      target: { value: '  I build interfaces.  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await screen.findByText(CORE_QUESTIONS[1])
    await waitFor(() =>
      expect(mockTurn).toHaveBeenCalledWith('demo-athon', 'q0', 'I build interfaces.'),
    )
    expect(screen.getByText(/Question 2 of 6/)).toBeTruthy()
  })

  it('rejects a blank answer without calling the server again', async () => {
    renderAtSlug()
    await screen.findByRole('button', { name: 'Send answer' })
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(await screen.findByText(/Write an answer before continuing/)).toBeTruthy()
    expect(mockTurn).toHaveBeenCalledTimes(1)
  })

  it('walks the full six questions and navigates to the profile page when the interview completes', async () => {
    for (let core = 0; core < 6; core++) {
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(core, core) })
    }
    mockTurn.mockResolvedValueOnce({
      ok: true,
      data: { ...turnAt(5, 5), status: 'completed' as const, currentCoreIndex: 5 },
    })
    renderAtSlug()
    for (let core = 0; core < 6; core++) {
      await screen.findByText(CORE_QUESTIONS[core])
      fireEvent.change(screen.getByRole('textbox', { name: /Your answer/i }), {
        target: { value: `Answer ${core + 1}` },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    }
    // The seventh response (completed) navigates to the profile page.
    expect(await screen.findByTestId('profile-page')).toBeTruthy()
    expect(mockTurn).toHaveBeenCalledTimes(7)
  })

  it('resumes mid-interview at the saved pending question', async () => {
    mockTurn.mockResolvedValue({ ok: true, data: turnAt(3, 3) })
    renderAtSlug()
    expect(await screen.findByText(CORE_QUESTIONS[3])).toBeTruthy()
    expect(screen.getByText(/Question 4 of 6/)).toBeTruthy()
    // Earlier questions and answers are in the transcript, none after.
    expect(screen.getByText(CORE_QUESTIONS[0])).toBeTruthy()
    expect(screen.getByText('Answer 3')).toBeTruthy()
    expect(screen.queryByText(CORE_QUESTIONS[4])).toBeNull()
  })

  it('offers Continue when no question is pending (an interrupted turn after the answer saved)', async () => {
    const answeredOnly = turnAt(1, 1)
    answeredOnly.messages = answeredOnly.messages.filter((m) => m.id !== 'q1')
    mockTurn.mockResolvedValue({ ok: true, data: answeredOnly })
    renderAtSlug()
    expect(await screen.findByText('Answer 1')).toBeTruthy()
    expect(screen.getByText(/Your last answer is saved/)).toBeTruthy()
    const retry = screen.getByRole('button', { name: 'Continue' })
    expect((retry as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(retry)
    await waitFor(() => expect(mockTurn).toHaveBeenCalledTimes(2))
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
    mockTurn.mockRejectedValueOnce(new TypeError('fetch failed'))
    mockTurn.mockResolvedValue({ ok: true, data: turnAt(0, 0) })
    renderAtSlug()
    expect(await screen.findByRole('alert')).toBeTruthy()
    const retry = screen.getByRole('button', { name: 'Try again' })
    expect((retry as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(retry)
    expect(await screen.findByText(CORE_QUESTIONS[0])).toBeTruthy()
    expect(mockTurn).toHaveBeenCalledTimes(2)
  })
})
