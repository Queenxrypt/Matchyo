import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext, type AuthContextValue } from '../auth/AuthContext'
import { testUser } from '../test/testAuth'
import { CONTRIBUTION_SUGGESTIONS, CORE_QUESTIONS } from '../interviews/logic'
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
  // mockReset also drops queued mockResolvedValueOnce values, so a test that
  // doesn't consume all of its queued responses can't leak them into the next.
  mockTurn.mockReset()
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

  it('labels interview questions MATCHYO, never Interviewer', async () => {
    mockTurn.mockResolvedValue({ ok: true, data: turnAt(2, 2) })
    renderAtSlug()
    await screen.findByText(CORE_QUESTIONS[2])
    // Rendered uppercase (MATCHYO) by the label's existing CSS.
    expect(screen.getAllByText('Matchyo')).toHaveLength(3)
    expect(screen.getAllByText('You')).toHaveLength(2)
    expect(screen.queryByText(/Interviewer/i)).toBeNull()
  })

  it('shows no suggestions on questions other than question 4', async () => {
    mockTurn.mockResolvedValue({ ok: true, data: turnAt(2, 2) })
    renderAtSlug()
    await screen.findByText(CORE_QUESTIONS[2])
    expect(screen.queryByRole('button', { name: 'Frontend development' })).toBeNull()
  })

  describe('question 4 suggestions', () => {
    const suggestion = (name: string) => screen.getByRole('button', { name })
    const textbox = () => screen.getByRole('textbox', { name: /Your answer/i })
    const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))

    beforeEach(() => {
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(3, 3) })
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(4, 4) })
    })

    it('shows the reworded question with every optional suggestion, none selected', async () => {
      renderAtSlug()
      expect(await screen.findByText('What would you like to contribute to a team?')).toBeTruthy()
      for (const name of CONTRIBUTION_SUGGESTIONS) {
        expect(suggestion(name).getAttribute('aria-pressed')).toBe('false')
      }
      expect(screen.getByText(/optional, choose any/)).toBeTruthy()
    })

    it('allows several suggestions to be selected and deselected', async () => {
      renderAtSlug()
      await screen.findByText(CORE_QUESTIONS[3])
      fireEvent.click(suggestion('Frontend development'))
      fireEvent.click(suggestion('UI/UX design'))
      fireEvent.click(suggestion('Backend development'))
      fireEvent.click(suggestion('Backend development'))
      expect(suggestion('Frontend development').getAttribute('aria-pressed')).toBe('true')
      expect(suggestion('UI/UX design').getAttribute('aria-pressed')).toBe('true')
      expect(suggestion('Backend development').getAttribute('aria-pressed')).toBe('false')
    })

    it('saves selected suggestions together with custom text as the answer', async () => {
      renderAtSlug()
      await screen.findByText(CORE_QUESTIONS[3])
      fireEvent.click(suggestion('UI/UX design'))
      fireEvent.click(suggestion('Frontend development'))
      fireEvent.change(textbox(), { target: { value: '  Mostly React and design systems.  ' } })
      send()
      await screen.findByText(CORE_QUESTIONS[4])
      expect(mockTurn).toHaveBeenLastCalledWith(
        'demo-athon',
        'q3',
        'Selected: Frontend development, UI/UX design\n\nMostly React and design systems.',
      )
    })

    it('submits a typed answer without any suggestions', async () => {
      renderAtSlug()
      await screen.findByText(CORE_QUESTIONS[3])
      fireEvent.change(textbox(), { target: { value: 'Whatever the team needs most.' } })
      send()
      await screen.findByText(CORE_QUESTIONS[4])
      expect(mockTurn).toHaveBeenLastCalledWith('demo-athon', 'q3', 'Whatever the team needs most.')
    })

    it("accepts \"I'm not sure yet\" on its own as a valid answer", async () => {
      renderAtSlug()
      await screen.findByText(CORE_QUESTIONS[3])
      fireEvent.click(suggestion("I'm not sure yet"))
      send()
      await screen.findByText(CORE_QUESTIONS[4])
      expect(mockTurn).toHaveBeenLastCalledWith('demo-athon', 'q3', "Selected: I'm not sure yet")
      expect(screen.queryByText(/Write an answer before continuing/)).toBeNull()
    })

    it('still rejects an empty answer with nothing selected', async () => {
      renderAtSlug()
      await screen.findByText(CORE_QUESTIONS[3])
      send()
      expect(await screen.findByText(/Write an answer before continuing/)).toBeTruthy()
      expect(mockTurn).toHaveBeenCalledTimes(1)
    })
  })

  it('shows a saved question 4 answer, line breaks intact, after resuming', async () => {
    const resumed = turnAt(4, 4)
    resumed.messages = resumed.messages.map((m) =>
      m.id === 'a3' ? { ...m, content: 'Selected: Backend development\n\nAPIs and data.' } : m,
    )
    mockTurn.mockResolvedValue({ ok: true, data: resumed })
    renderAtSlug()
    await screen.findByText(CORE_QUESTIONS[4])
    const saved = screen.getByText(/Selected: Backend development/)
    expect(saved.textContent).toBe('Selected: Backend development\n\nAPIs and data.')
    expect(saved.className).toContain('whitespace-pre-line')
    // Suggestions are only offered while question 4 is pending.
    expect(screen.queryByRole('button', { name: 'Backend development' })).toBeNull()
  })

  describe('failed submission keeps the draft', () => {
    const textbox = () => screen.getByRole('textbox', { name: /Your answer/i }) as HTMLTextAreaElement
    const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    const tryAgain = () => fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    const failure = { ok: false as const, status: 500, message: 'Something went wrong. Please try again.' }

    it.each([0, 1, 2, 4, 5])(
      'restores the typed answer on question %i (0-based) after a failure, then clears it once saved',
      async (core) => {
        mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(core, core) })
        mockTurn.mockResolvedValueOnce(failure)
        // Try again: the answer was not saved, so the same question is still pending.
        mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(core, core) })
        const next = core < 5 ? turnAt(core + 1, core + 1) : { ...turnAt(5, 5), status: 'completed' as const }
        mockTurn.mockResolvedValueOnce({ ok: true, data: next })
        renderAtSlug()

        await screen.findByText(CORE_QUESTIONS[core])
        fireEvent.change(textbox(), { target: { value: `My answer to ${core + 1}` } })
        send()

        // Existing error message and retry behaviour are unchanged.
        expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy()
        tryAgain()

        // The draft is restored in the form.
        await screen.findByRole('button', { name: 'Send answer' })
        expect(textbox().value).toBe(`My answer to ${core + 1}`)

        // Resubmitting sends the same answer; success clears the box.
        send()
        if (core < 5) {
          await screen.findByText(CORE_QUESTIONS[core + 1])
          expect(textbox().value).toBe('')
        } else {
          expect(await screen.findByTestId('profile-page')).toBeTruthy()
        }
        expect(mockTurn).toHaveBeenNthCalledWith(2, 'demo-athon', `q${core}`, `My answer to ${core + 1}`)
        expect(mockTurn).toHaveBeenNthCalledWith(4, 'demo-athon', `q${core}`, `My answer to ${core + 1}`)
      },
    )

    it('restores question 4 suggestions and custom text after a failure, and retries successfully', async () => {
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(3, 3) })
      mockTurn.mockRejectedValueOnce(new TypeError('fetch failed'))
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(3, 3) })
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(4, 4) })
      renderAtSlug()

      await screen.findByText(CORE_QUESTIONS[3])
      fireEvent.click(screen.getByRole('button', { name: 'Backend development' }))
      fireEvent.click(screen.getByRole('button', { name: "I'm open to different roles" }))
      fireEvent.change(textbox(), { target: { value: 'APIs and databases.' } })
      send()

      expect(await screen.findByRole('alert')).toBeTruthy()
      tryAgain()
      await screen.findByRole('button', { name: 'Send answer' })

      // Both the selections and the custom text are back.
      expect(screen.getByRole('button', { name: 'Backend development' }).getAttribute('aria-pressed')).toBe('true')
      expect(
        screen.getByRole('button', { name: "I'm open to different roles" }).getAttribute('aria-pressed'),
      ).toBe('true')
      expect(screen.getByRole('button', { name: 'Frontend development' }).getAttribute('aria-pressed')).toBe('false')
      expect(textbox().value).toBe('APIs and databases.')

      send()
      await screen.findByText(CORE_QUESTIONS[4])
      const composed = "Selected: Backend development, I'm open to different roles\n\nAPIs and databases."
      expect(mockTurn).toHaveBeenNthCalledWith(2, 'demo-athon', 'q3', composed)
      expect(mockTurn).toHaveBeenNthCalledWith(4, 'demo-athon', 'q3', composed)

      // Cleared after success: question 5 starts empty, no suggestions carried over.
      expect(textbox().value).toBe('')
      expect(screen.queryByRole('button', { name: 'Backend development' })).toBeNull()
    })

    it('clears the draft when the retry shows the answer was saved despite the failure', async () => {
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(3, 3) })
      mockTurn.mockRejectedValueOnce(new TypeError('connection lost after save'))
      // The server had saved the answer: the next question is now pending.
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(4, 4) })
      renderAtSlug()

      await screen.findByText(CORE_QUESTIONS[3])
      fireEvent.click(screen.getByRole('button', { name: 'UI/UX design' }))
      fireEvent.change(textbox(), { target: { value: 'Design systems.' } })
      send()
      expect(await screen.findByRole('alert')).toBeTruthy()
      tryAgain()

      // The old draft must not be prefilled into question 5.
      await screen.findByText(CORE_QUESTIONS[4])
      expect(textbox().value).toBe('')
      expect(mockTurn).toHaveBeenCalledTimes(3)
    })

    it('keeps the draft visible while saving', async () => {
      let resolveSave: (value: { ok: true; data: ReturnType<typeof turnAt> }) => void = () => {}
      mockTurn.mockResolvedValueOnce({ ok: true, data: turnAt(0, 0) })
      mockTurn.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve }))
      renderAtSlug()
      await screen.findByText(CORE_QUESTIONS[0])
      fireEvent.change(textbox(), { target: { value: 'Still here while saving.' } })
      send()
      expect(await screen.findByRole('button', { name: 'Saving…' })).toBeTruthy()
      expect(textbox().value).toBe('Still here while saving.')
      resolveSave({ ok: true, data: turnAt(1, 1) })
      await screen.findByText(CORE_QUESTIONS[1])
      expect(textbox().value).toBe('')
    })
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
