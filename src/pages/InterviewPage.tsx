import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { LoadingScreen } from '../components/LoadingScreen'
import { TextAreaField } from '../components/TextField'
import { interviewTurn } from '../interviews/api'
import {
  CONTRIBUTION_QUESTION_INDEX,
  CONTRIBUTION_SUGGESTIONS,
  composeContributionAnswer,
  normalizeAnswer,
  validateAnswer,
} from '../interviews/logic'
import type { TurnResponse } from '../interviews/types'

const UNEXPECTED = 'Something went wrong. Please try again.'

/**
 * The event-specific interview: the six approved core questions, asked one at
 * a time in a fixed order, with progress, automatic save-and-resume, and an
 * error screen with retry. Every write goes through the server endpoint; the
 * database enforces the sequence. AI is used afterwards, for the profile.
 */
export function InterviewPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()

  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [turn, setTurn] = useState<TurnResponse | null>(null)
  const [answer, setAnswer] = useState('')
  /** Optional suggestions chosen for the contribution question (question 4). */
  const [selectedSuggestions, setSelectedSuggestions] = useState<string[]>([])
  const [answerError, setAnswerError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'submit' | 'retry' | null>(null)
  const slugRef = useRef(slug)
  /**
   * The question the current draft (typed answer + selected suggestions) was
   * submitted for. The draft is kept through a failed submission and its
   * retry, and cleared only once the server shows that question is no longer
   * pending (the answer was saved).
   */
  const draftQuestionIdRef = useRef<string | null>(null)

  const runTurn = useCallback(
    async (payload: { questionMessageId: string | null; answerText: string | null }) => {
      if (!slugRef.current) return
      try {
        const result = await interviewTurn(
          slugRef.current,
          payload.questionMessageId,
          payload.answerText,
        )
        if (!result.ok) {
          setPhase('error')
          setMessage(result.message)
          return
        }
        if (result.data.status === 'completed') {
          // The interview is done: move on to profile generation and review.
          navigate(`/hackathons/${slugRef.current}/profile`)
          return
        }
        // Clear the draft only when the server confirms its question was
        // answered; if that question is still pending, keep it for a retry.
        const latest = result.data.messages[result.data.messages.length - 1]
        const pendingId = latest?.role === 'question' ? latest.id : null
        if (draftQuestionIdRef.current !== null && draftQuestionIdRef.current !== pendingId) {
          draftQuestionIdRef.current = null
          setAnswer('')
          setSelectedSuggestions([])
        }
        setTurn(result.data)
        setPhase('ready')
      } catch {
        // An unexpected client-side failure must never leave the page stuck:
        // land on the error screen so Try again works.
        setPhase('error')
        setMessage(UNEXPECTED)
      }
    },
    [navigate],
  )

  useEffect(() => {
    // Deliberate fetch-on-mount (see HackathonsPage): starts or resumes the
    // interview in one call; the answer text is only sent on submit.
    // oxlint-disable-next-line react/set-state-in-effect
    void runTurn({ questionMessageId: null, answerText: null })
  }, [runTurn])

  const pending = turn?.messages[turn.messages.length - 1]
  const pendingIsQuestion = pending?.role === 'question'
  const answeredCores = new Set(
    (turn?.messages ?? []).filter((m) => m.role === 'answer').map((m) => m.coreIndex),
  ).size
  const totalCores = turn?.coreQuestionCount ?? 6
  // Suggestions belong to the core contribution question only (never to a
  // follow-up left over from an older interview).
  const showSuggestions =
    pendingIsQuestion &&
    pending.coreIndex === CONTRIBUTION_QUESTION_INDEX &&
    pending.followUpIndex === 0

  function toggleSuggestion(suggestion: string) {
    setSelectedSuggestions((current) =>
      current.includes(suggestion)
        ? current.filter((item) => item !== suggestion)
        : [...current, suggestion],
    )
    if (answerError) setAnswerError(null)
  }

  async function handleSubmit() {
    if (!turn || !pending || busy) return
    // Selected suggestions and the typed text are saved together as one answer.
    const composed = showSuggestions ? composeContributionAnswer(selectedSuggestions, answer) : answer
    const error = validateAnswer(composed)
    setAnswerError(error)
    if (error || !pendingIsQuestion) return
    setBusy('submit')
    setPhase('ready')
    // The draft stays in place while saving: runTurn clears it only after the
    // server confirms the answer, so a failed submission loses nothing.
    draftQuestionIdRef.current = pending.id
    try {
      await runTurn({ questionMessageId: pending.id, answerText: normalizeAnswer(composed) })
    } finally {
      // Always reset: a stuck busy flag would dead-end every later action.
      setBusy(null)
    }
  }

  async function handleRetry() {
    if (busy) return
    setBusy('retry')
    try {
      await runTurn({ questionMessageId: null, answerText: null })
    } finally {
      setBusy(null)
    }
  }

  if (phase === 'loading') return <LoadingScreen label="Loading your interview" />

  if (phase === 'error')
    return (
      <Container className="max-w-3xl py-14 sm:py-20">
        <p className="text-sm font-semibold tracking-widest text-orange uppercase">Interview</p>
        <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
          Your interview
        </h1>
        <div className="mt-8 max-w-xl">
          <FormAlert>{message}</FormAlert>
          <div className="mt-4 flex flex-wrap gap-3">
            {slug && (
              <ButtonRouteLink to={`/hackathons/${slug}`} variant="outline" size="sm">
                Back to the hackathon
              </ButtonRouteLink>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleRetry()}
              disabled={busy !== null}
            >
              {busy === 'retry' ? 'Retrying…' : 'Try again'}
            </Button>
          </div>
        </div>
      </Container>
    )

  return (
    <Container className="max-w-3xl py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Interview</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        Build your profile
      </h1>
      <p className="mt-5 max-w-2xl leading-relaxed text-warm-white/80">
        Answer six short questions about yourself for this hackathon. Your progress is saved
        automatically, so you can leave and pick up where you left off any time.
      </p>

      {/* Progress through the six core questions */}
      <div className="mt-8 max-w-xl" aria-live="polite">
        <div className="flex items-center justify-between text-sm text-grey">
          <span>
            Question {Math.min(answeredCores + (pendingIsQuestion ? 1 : 0), totalCores)} of{' '}
            {totalCores}
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={totalCores}
          aria-valuenow={answeredCores}
          className="mt-2 h-2 overflow-hidden rounded-full border border-warm-white/10 bg-ink"
        >
          <div
            className="h-full rounded-full bg-orange transition-[width] motion-reduce:transition-none"
            style={{ width: `${Math.round((answeredCores / totalCores) * 100)}%` }}
          />
        </div>
      </div>

      {/* Transcript */}
      <ol className="mt-8 space-y-4">
        {(turn?.messages ?? []).map((m) => (
          <li
            key={m.id}
            className={
              m.role === 'question'
                ? 'rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-5'
                : 'rounded-3xl border border-burgundy/40 bg-burgundy/10 p-5'
            }
          >
            <p className="text-xs font-semibold tracking-widest text-grey uppercase">
              {m.role === 'question' ? 'Matchyo' : 'You'}
            </p>
            <p className="mt-2 leading-relaxed whitespace-pre-line text-warm-white/90">{m.content}</p>
          </li>
        ))}
      </ol>

      {/* Pending question + answer form */}
      {pendingIsQuestion ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void handleSubmit()
          }}
          className="mt-8 space-y-4"
        >
          {showSuggestions && (
            <fieldset>
              <legend className="text-sm font-medium text-warm-white">
                Suggestions <span className="font-normal text-grey">(optional, choose any)</span>
              </legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {CONTRIBUTION_SUGGESTIONS.map((suggestion) => {
                  const selected = selectedSuggestions.includes(suggestion)
                  return (
                    <button
                      key={suggestion}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleSuggestion(suggestion)}
                      disabled={busy !== null}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60 ${
                        selected
                          ? 'border-orange bg-orange/15 text-warm-white hover:bg-orange/25 active:bg-orange/30'
                          : 'border-warm-white/20 text-warm-white/80 hover:border-warm-white/45 hover:bg-warm-white/[0.06] hover:text-warm-white active:bg-warm-white/10'
                      }`}
                    >
                      {selected && (
                        <span aria-hidden="true" className="text-orange">
                          ✓
                        </span>
                      )}
                      {suggestion}
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )}
          <TextAreaField
            label="Your answer"
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value)
              if (answerError) setAnswerError(null)
            }}
            error={answerError ?? undefined}
            hint={
              showSuggestions
                ? 'Pick any suggestions that fit, write in your own words, or both.'
                : 'Write as much or as little as you like.'
            }
            disabled={busy !== null}
            rows={4}
          />
          <div>
            <Button type="submit" variant="primary" disabled={busy !== null}>
              {busy === 'submit' ? 'Saving…' : 'Send answer'}
            </Button>
          </div>
        </form>
      ) : (
        // No pending question (for example a turn interrupted after the answer
        // was saved): the answer is kept, and Continue asks for the next one.
        <div className="mt-8 max-w-xl">
          <FormAlert tone="info">Your last answer is saved.</FormAlert>
          <div className="mt-4">
            <Button variant="primary" onClick={() => void handleRetry()} disabled={busy !== null}>
              {busy === 'retry' ? 'Continuing…' : 'Continue'}
            </Button>
          </div>
        </div>
      )}
    </Container>
  )
}
