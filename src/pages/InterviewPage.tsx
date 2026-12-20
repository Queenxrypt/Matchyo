import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { LoadingScreen } from '../components/LoadingScreen'
import { TextAreaField } from '../components/TextField'
import { interviewTurn } from '../interviews/api'
import { normalizeAnswer, validateAnswer } from '../interviews/logic'
import type { TurnResponse } from '../interviews/types'

const UNEXPECTED = 'Something went wrong. Please try again.'

/**
 * The event-specific AI interview: one question at a time, progress through
 * the six core questions, automatic save-and-resume, and explicit states for
 * retries and unavailable AI. Every write goes through the server endpoint;
 * the database enforces sequencing and the two-follow-up cap.
 */
export function InterviewPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()

  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [turn, setTurn] = useState<TurnResponse | null>(null)
  const [answer, setAnswer] = useState('')
  const [answerError, setAnswerError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'submit' | 'retry' | null>(null)
  const slugRef = useRef(slug)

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

  async function handleSubmit() {
    if (!turn || !pending || busy) return
    const error = validateAnswer(answer)
    setAnswerError(error)
    if (error || !pendingIsQuestion) return
    setBusy('submit')
    setPhase('ready')
    // runTurn replaces the whole state from the server response, so the
    // answer box is cleared optimistically and refilled if the turn failed.
    const submitted = answer
    setAnswer('')
    try {
      await runTurn({ questionMessageId: pending.id, answerText: normalizeAnswer(submitted) })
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
        Answer a few questions about yourself for this hackathon. Your progress is saved
        automatically — you can leave and pick up where you left off any time.
      </p>

      {/* Progress through the six core questions */}
      <div className="mt-8 max-w-xl" aria-live="polite">
        <div className="flex items-center justify-between text-sm text-grey">
          <span>
            Core question {Math.min(answeredCores + (pendingIsQuestion ? 1 : 0), totalCores)} of{' '}
            {totalCores}
          </span>
          <span>
            {turn?.followUpsUsed ?? 0}/2 follow-ups used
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
            className="h-full rounded-full bg-orange transition-all"
            style={{ width: `${Math.round((answeredCores / totalCores) * 100)}%` }}
          />
        </div>
      </div>

      {!turn?.followUpsAvailable && (
        <div className="mt-6 max-w-xl">
          <FormAlert tone="info">
            AI follow-ups are unavailable right now, so you’ll be asked the six main questions only.
          </FormAlert>
        </div>
      )}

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
              {m.role === 'question'
                ? m.followUpIndex > 0
                  ? `Interviewer · follow-up`
                  : 'Interviewer'
                : 'You'}
            </p>
            <p className="mt-2 leading-relaxed text-warm-white/90">{m.content}</p>
          </li>
        ))}
      </ol>

      {/* Pending question + answer form, or retry state */}
      {turn?.requiresRetry ? (
        <div className="mt-8 max-w-xl rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 sm:p-8">
          <FormAlert tone="info">
            Your answer is saved, but the next question couldn’t be generated. Nothing was lost —
            try again to continue.
          </FormAlert>
          <div className="mt-4">
            <Button variant="primary" onClick={() => void handleRetry()} disabled={busy !== null}>
              {busy === 'retry' ? 'Retrying…' : 'Continue'}
            </Button>
          </div>
        </div>
      ) : pendingIsQuestion ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void handleSubmit()
          }}
          className="mt-8 space-y-4"
        >
          <TextAreaField
            label="Your answer"
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value)
              if (answerError) setAnswerError(null)
            }}
            error={answerError ?? undefined}
            hint="Write as much or as little as you like — a follow-up may ask for more."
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
        <div className="mt-8 max-w-xl">
          <FormAlert tone="info">Your interview is complete.</FormAlert>
        </div>
      )}
    </Container>
  )
}
