import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button, ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { LoadingScreen } from '../components/LoadingScreen'
import { StringListEditor } from '../components/StringListEditor'
import { TextAreaField } from '../components/TextField'
import { confirmMyProfile, extractProfile, loadMyInterviewState, saveProfileEdit } from '../interviews/api'
import {
  EMPTY_PROFILE_FIELDS,
  hasProfileErrors,
  normalizeProfileFields,
  profileFieldsOf,
  validateProfileFields,
} from '../interviews/logic'
import type { ParticipantProfile, ProfileFields } from '../interviews/types'
import type { ProfileFieldErrors } from '../interviews/logic'

const UNEXPECTED = 'Something went wrong. Please try again.'

/**
 * Profile review: generates (via the server's Fireworks extraction), lets the
 * participant correct every section, and requires explicit confirmation
 * before the profile can be used for matching. Editing a confirmed profile
 * reopens it as a draft until it is confirmed again.
 */
export function ProfileReviewPage() {
  const { slug } = useParams<{ slug: string }>()

  const [phase, setPhase] = useState<'loading' | 'generating' | 'ready' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [profile, setProfile] = useState<ParticipantProfile | null>(null)
  const [aiAvailable, setAiAvailable] = useState(true)
  const [extractionFailed, setExtractionFailed] = useState(false)
  const [editing, setEditing] = useState(true)
  const [values, setValues] = useState<ProfileFields>(EMPTY_PROFILE_FIELDS)
  const [errors, setErrors] = useState<ProfileFieldErrors>({})
  const [busy, setBusy] = useState<'save' | 'confirm' | null>(null)

  const generate = useCallback(async () => {
    if (!slug) return
    setPhase('generating')
    const result = await extractProfile(slug)
    if (!result.ok) {
      setPhase('error')
      setMessage(result.message)
      return
    }
    setProfile(result.data.profile)
    setAiAvailable(result.data.aiAvailable)
    setExtractionFailed(result.data.extractionFailed)
    setValues(profileFieldsOf(result.data.profile))
    setEditing(true)
    setPhase('ready')
  }, [slug])

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    void (async () => {
      try {
        const state = await loadMyInterviewState(slug)
        if (cancelled) return
        if (!state.ok) {
          setPhase('error')
          setMessage(state.message)
          return
        }
        if (!state.state.interview || state.state.interview.status !== 'completed') {
          setPhase('error')
          setMessage('Finish your interview first — your profile is generated from your answers.')
          return
        }
        if (state.state.profile) {
          setProfile(state.state.profile)
          setValues(profileFieldsOf(state.state.profile))
          setEditing(state.state.profile.status !== 'confirmed')
          setPhase('ready')
          return
        }
        await generate()
      } catch {
        // A failed state load must land on the error screen (with Try again),
        // never leave the page spinning forever.
        if (!cancelled) {
          setPhase('error')
          setMessage(UNEXPECTED)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [slug, generate])

  async function handleSave() {
    if (!slug || busy) return
    const fieldErrors = validateProfileFields(values)
    setErrors(fieldErrors)
    if (hasProfileErrors(fieldErrors)) return
    setBusy('save')
    try {
      const result = await saveProfileEdit(slug, normalizeProfileFields(values))
      if (!result.ok) {
        setMessage(result.message)
        return
      }
      setMessage('')
      setProfile(result.data)
      setValues(profileFieldsOf(result.data))
    } catch {
      setMessage(UNEXPECTED)
    } finally {
      setBusy(null)
    }
  }

  async function handleConfirm() {
    if (!slug || busy) return
    setBusy('confirm')
    try {
      const result = await confirmMyProfile(slug)
      if (!result.ok) {
        setMessage(result.message)
        // 409 "already confirmed": refresh to the confirmed view.
        if (result.status === 409 && profile?.status !== 'confirmed') {
          const refreshed = await loadMyInterviewState(slug)
          if (refreshed.ok && refreshed.state.profile) {
            setProfile(refreshed.state.profile)
            setEditing(false)
            setMessage('')
          }
        }
        return
      }
      setMessage('')
      setProfile(result.data)
      setEditing(false)
    } catch {
      setMessage(UNEXPECTED)
    } finally {
      setBusy(null)
    }
  }

  if (phase === 'loading' || phase === 'generating')
    return (
      <LoadingScreen
        label={phase === 'loading' ? 'Loading your profile' : 'Generating your profile from your interview'}
      />
    )

  const needsInterview = message.includes('Finish your interview')

  if (phase === 'error')
    return (
      <Container className="max-w-3xl py-14 sm:py-20">
        <p className="text-sm font-semibold tracking-widest text-orange uppercase">Profile</p>
        <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
          Your hackathon profile
        </h1>
        <div className="mt-8 max-w-xl">
          <FormAlert>{message}</FormAlert>
          <div className="mt-4 flex flex-wrap gap-3">
            {slug && (
              <ButtonRouteLink
                to={`/hackathons/${slug}/interview`}
                variant={needsInterview ? 'primary' : 'outline'}
                size="sm"
              >
                {needsInterview ? 'Resume your interview' : 'Go to your interview'}
              </ButtonRouteLink>
            )}
            {!needsInterview && (
              <Button variant="outline" size="sm" onClick={() => void generate()}>
                Try again
              </Button>
            )}
          </div>
        </div>
      </Container>
    )

  const confirmed = profile?.status === 'confirmed'

  return (
    <Container className="max-w-3xl py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Profile</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        Your hackathon profile
      </h1>
      <p className="mt-5 max-w-2xl leading-relaxed text-warm-white/80">
        This profile is specific to this hackathon.{' '}
        {confirmed
          ? 'It’s confirmed and used for teammate matching in this hackathon.'
          : 'Confirm it when it looks right — a confirmed profile is required before you can be matched with teammates.'}
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <span
          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
            confirmed
              ? 'border-orange/60 bg-orange/15 text-orange'
              : 'border-warm-white/15 bg-warm-white/5 text-grey'
          }`}
        >
          {confirmed ? 'Confirmed' : 'Draft'}
        </span>
        {confirmed && slug && (
          <ButtonRouteLink to={`/hackathons/${slug}/matches`} variant="primary" size="sm">
            Find teammates
          </ButtonRouteLink>
        )}
        {extractionFailed && (
          <span className="rounded-full border border-warm-white/15 bg-warm-white/5 px-2.5 py-0.5 text-xs text-grey">
            Entered by you
          </span>
        )}
      </div>

      {message && (
        <div className="mt-6 max-w-xl">
          <FormAlert>{message}</FormAlert>
        </div>
      )}

      {extractionFailed && phase === 'ready' && (
        <div className="mt-6 max-w-xl">
          <FormAlert tone="info">
            {aiAvailable
              ? 'We couldn’t generate your profile automatically from your answers, so it’s empty — fill in what you’d like below.'
              : 'AI is unavailable right now, so your profile is empty — fill in what you’d like below.'}{' '}
            At least one detail is needed before you can confirm.
          </FormAlert>
        </div>
      )}

      {!editing && profile ? (
        <div className="mt-10 space-y-6">
          <SummaryList label="Skills" items={profile.skills} />
          <SummaryList label="Project interests" items={profile.project_interests} />
          <SummaryText label="Building experience" text={profile.experience_summary} />
          <SummaryList label="Preferred roles" items={profile.preferred_roles} />
          <SummaryText label="Goal for this hackathon" text={profile.hackathon_goal} />
          <SummaryText label="Looking for in teammates" text={profile.teammate_preferences} />
          <p className="text-sm text-grey">
            Editing returns your profile to draft until you confirm it again.
          </p>
          <Button variant="primary" onClick={() => setEditing(true)}>
            Edit profile
          </Button>
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void handleSave()
          }}
          className="mt-10 space-y-6"
        >
          <StringListEditor
            label="Skills"
            values={values.skills}
            onChange={(skills) => {
              setValues((current) => ({ ...current, skills }))
              setErrors((current) => ({ ...current, skills: undefined }))
            }}
            error={errors.skills}
            hint="What you’re good at, a few words each."
            addLabel="Add skill"
            itemPlaceholder="e.g. TypeScript"
          />
          <StringListEditor
            label="Project interests"
            values={values.project_interests}
            onChange={(project_interests) => {
              setValues((current) => ({ ...current, project_interests }))
              setErrors((current) => ({ ...current, project_interests: undefined }))
            }}
            error={errors.project_interests}
            hint="Kinds of projects you enjoy."
            addLabel="Add interest"
            itemPlaceholder="e.g. developer tools"
          />
          <TextAreaField
            label="Building experience"
            value={values.experience_summary}
            onChange={(event) => {
              setValues((current) => ({ ...current, experience_summary: event.target.value }))
              setErrors((current) => ({ ...current, experience_summary: undefined }))
            }}
            error={errors.experience_summary}
            hint="What you’ve built before."
            rows={3}
          />
          <StringListEditor
            label="Preferred roles"
            values={values.preferred_roles}
            onChange={(preferred_roles) => {
              setValues((current) => ({ ...current, preferred_roles }))
              setErrors((current) => ({ ...current, preferred_roles: undefined }))
            }}
            error={errors.preferred_roles}
            hint="Where you’d like to work in a team."
            addLabel="Add role"
            itemPlaceholder="e.g. frontend"
          />
          <TextAreaField
            label="Goal for this hackathon"
            value={values.hackathon_goal}
            onChange={(event) => {
              setValues((current) => ({ ...current, hackathon_goal: event.target.value }))
              setErrors((current) => ({ ...current, hackathon_goal: undefined }))
            }}
            error={errors.hackathon_goal}
            hint="What you want to build here."
            rows={3}
          />
          <TextAreaField
            label="Looking for in teammates"
            value={values.teammate_preferences}
            onChange={(event) => {
              setValues((current) => ({ ...current, teammate_preferences: event.target.value }))
              setErrors((current) => ({ ...current, teammate_preferences: undefined }))
            }}
            error={errors.teammate_preferences}
            hint="What matters to you in teammates."
            rows={3}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy !== null}>
              {busy === 'save' ? 'Saving…' : 'Save changes'}
            </Button>
            <Button
              variant="primary"
              disabled={busy !== null || confirmed}
              onClick={() => void handleConfirm()}
            >
              {busy === 'confirm' ? 'Confirming…' : 'Confirm profile'}
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-grey">
            Your profile must be confirmed before it can be used for teammate matching in this
            hackathon. Leave a section empty if it isn’t relevant — at least one detail is needed
            before confirming.
          </p>
        </form>
      )}
    </Container>
  )
}

function SummaryList({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <section>
      <h2 className="text-sm font-semibold tracking-widest text-grey uppercase">{label}</h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => (
          <li
            key={item}
            className="inline-flex items-center rounded-full border border-burgundy/80 bg-burgundy/20 px-3 py-1 text-sm text-warm-white/85"
          >
            {item}
          </li>
        ))}
      </ul>
    </section>
  )
}

function SummaryText({ label, text }: { label: string; text: string }) {
  if (!text.trim()) return null
  return (
    <section>
      <h2 className="text-sm font-semibold tracking-widest text-grey uppercase">{label}</h2>
      <p className="mt-3 leading-relaxed text-warm-white/90">{text}</p>
    </section>
  )
}
