import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { Button, ButtonRouteLink } from '../../components/Button'
import { Container } from '../../components/Container'
import { FormAlert } from '../../components/FormAlert'
import { LoadingScreen } from '../../components/LoadingScreen'
import { TextAreaField, TextField } from '../../components/TextField'
import { TimeZoneSelect } from '../../components/TimeZoneSelect'
import { createHackathon, getHackathonById, updateHackathon } from '../../hackathons/api'
import { hackathonErrorMessage } from '../../hackathons/errors'
import {
  EMPTY_HACKATHON_FORM,
  formToHackathonInsert,
  hackathonToForm,
  toSlug,
  validateHackathonForm,
  zonedToUtc,
  type HackathonFormErrors,
  type HackathonFormValues,
  type PrizeDraft,
} from '../../hackathons/logic'

const DATE_HINT = 'Entered in the event time zone. Leave blank if not confirmed.'

/** Create or edit a hackathon listing. New listings start as drafts. */
export function AdminHackathonFormPage({ mode }: { mode: 'new' | 'edit' }) {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const navigate = useNavigate()

  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>(mode === 'new' ? 'ready' : 'loading')
  const [loadMessage, setLoadMessage] = useState('')
  const [values, setValues] = useState<HackathonFormValues>(EMPTY_HACKATHON_FORM)
  const [errors, setErrors] = useState<HackathonFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const slugTouched = useRef(false)
  // Offsets in the time-zone picker follow DST rules at the event's start date
  // when one has been entered, so they stay honest across the year.
  const zoneReference = useMemo(() => {
    if (!values.startsAt) return undefined
    const start = zonedToUtc(values.startsAt, values.timezone)
    return Number.isNaN(start.getTime()) ? undefined : start
  }, [values.startsAt, values.timezone])

  useEffect(() => {
    if (mode === 'new' || !id) return
    let cancelled = false
    getHackathonById(id)
      .then((hackathon) => {
        if (cancelled) return
        if (!hackathon) {
          setLoadMessage('This hackathon no longer exists.')
          setPhase('error')
          return
        }
        setValues(hackathonToForm(hackathon))
        slugTouched.current = true
        setPhase('ready')
      })
      .catch((error) => {
        if (cancelled) return
        setLoadMessage(hackathonErrorMessage(error))
        setPhase('error')
      })
    return () => {
      cancelled = true
    }
  }, [mode, id])

  function update<K extends keyof HackathonFormValues>(field: K, value: HackathonFormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }))
    if (errors[field as keyof HackathonFormErrors]) {
      setErrors((current) => ({ ...current, [field]: undefined }))
    }
    if (field === 'name' && !slugTouched.current) {
      setValues((current) => ({ ...current, slug: toSlug(String(value)) }))
    }
    if (field === 'slug' && value) slugTouched.current = true
  }

  function updatePrize(index: number, field: keyof PrizeDraft, value: string) {
    setValues((current) => {
      const prizes = current.prizes.map((prize, i) =>
        i === index ? { ...prize, [field]: value } : prize,
      )
      return { ...current, prizes }
    })
    setErrors((current) => ({ ...current, prizes: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setFormError(null)

    const nextErrors = validateHackathonForm(values)
    setErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) return

    const insert = formToHackathonInsert(values)
    setSubmitting(true)
    const result =
      mode === 'new'
        ? user
          ? await createHackathon(insert, user.id)
          : { ok: false as const, message: 'Your session expired. Log in and try again.' }
        : id
          ? await updateHackathon(id, insert)
          : { ok: false as const, message: 'Missing hackathon id.' }
    setSubmitting(false)

    if (!result.ok) {
      setFormError(result.message)
      return
    }
    // Both create and edit return to the management list on success.
    navigate('/admin/hackathons')
  }

  if (phase === 'loading') return <LoadingScreen label="Loading hackathon" />
  if (phase === 'error')
    return (
      <Container className="py-24">
        <FormAlert>{loadMessage}</FormAlert>
        <div className="mt-4">
          <ButtonRouteLink to="/admin/hackathons" variant="outline" size="sm">
            Back to management
          </ButtonRouteLink>
        </div>
      </Container>
    )

  return (
    <Container className="max-w-3xl py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Admin</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        {mode === 'new' ? 'New hackathon' : 'Edit hackathon'}
      </h1>
      <p className="mt-5 max-w-2xl leading-relaxed text-warm-white/80">
        {mode === 'new'
          ? 'New listings start as drafts and appear publicly only after you publish them. Leave anything unconfirmed blank — blank fields are shown as unavailable, never invented.'
          : 'Changes apply immediately to the live listing. Unpublishing keeps memberships intact.'}
      </p>

      <form noValidate onSubmit={handleSubmit} className="mt-10 space-y-6">
        {formError && <FormAlert>{formError}</FormAlert>}

        <TextField
          label="Name"
          value={values.name}
          onChange={(e) => update('name', e.target.value)}
          error={errors.name}
          disabled={submitting}
          required
        />
        <TextField
          label="URL slug"
          value={values.slug}
          onChange={(e) => update('slug', e.target.value)}
          error={errors.slug}
          hint={`Shown as /hackathons/${values.slug || 'slug'}`}
          disabled={submitting}
          required
        />
        <TextAreaField
          label="Description"
          value={values.description}
          onChange={(e) => update('description', e.target.value)}
          error={errors.description}
          disabled={submitting}
          required
        />
        <TextField
          label="Organiser"
          value={values.organiser}
          onChange={(e) => update('organiser', e.target.value)}
          error={errors.organiser}
          disabled={submitting}
          required
        />
        <TextField
          label="Official page link"
          type="url"
          inputMode="url"
          placeholder="https://…"
          value={values.officialUrl}
          onChange={(e) => update('officialUrl', e.target.value)}
          error={errors.officialUrl}
          disabled={submitting}
          required
        />

        <TimeZoneSelect
          label="Event time zone"
          value={values.timezone}
          onChange={(zone) => update('timezone', zone)}
          error={errors.timezone}
          hint="Dates below are entered in this zone, and event times are shown in it."
          disabled={submitting}
          at={zoneReference}
        />

        <div className="grid gap-6 sm:grid-cols-2">
          <TextField
            label="Starts"
            type="datetime-local"
            value={values.startsAt}
            onChange={(e) => update('startsAt', e.target.value)}
            error={errors.startsAt}
            hint={DATE_HINT}
            disabled={submitting}
          />
          <TextField
            label="Ends"
            type="datetime-local"
            value={values.endsAt}
            onChange={(e) => update('endsAt', e.target.value)}
            error={errors.endsAt}
            hint={DATE_HINT}
            disabled={submitting}
          />
          <TextField
            label="Applications close"
            type="datetime-local"
            value={values.registrationDeadline}
            onChange={(e) => update('registrationDeadline', e.target.value)}
            error={errors.registrationDeadline}
            hint="Optional. Blank = open while the event runs."
            disabled={submitting}
          />
          <TextField
            label="Submissions close"
            type="datetime-local"
            value={values.submissionDeadline}
            onChange={(e) => update('submissionDeadline', e.target.value)}
            error={errors.submissionDeadline}
            hint="Optional."
            disabled={submitting}
          />
        </div>

        <TextField
          label="Prize summary"
          value={values.prizePool}
          onChange={(e) => update('prizePool', e.target.value)}
          error={errors.prizePool}
          hint='Shown only when filled in, e.g. "Up to USD 10,000".'
          disabled={submitting}
        />

        <fieldset disabled={submitting} className="space-y-3">
          <legend className="text-sm font-medium text-warm-white">Prize breakdown (optional)</legend>
          {values.prizes.map((prize, index) => (
            <div key={index} className="flex items-start gap-2">
              <TextField
                hideLabel
                label={`Place for prize ${index + 1}`}
                placeholder="Place, e.g. 1st"
                value={prize.place}
                onChange={(e) => updatePrize(index, 'place', e.target.value)}
                className="flex-1"
              />
              <TextField
                hideLabel
                label={`Reward for prize ${index + 1}`}
                placeholder="Reward"
                value={prize.reward}
                onChange={(e) => updatePrize(index, 'reward', e.target.value)}
                className="flex-1"
              />
              <Button
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() =>
                  setValues((current) => ({
                    ...current,
                    prizes: current.prizes.filter((_, i) => i !== index),
                  }))
                }
              >
                Remove
              </Button>
            </div>
          ))}
          {errors.prizes && <p className="text-sm text-coral">{errors.prizes}</p>}
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setValues((current) => ({ ...current, prizes: [...current.prizes, { place: '', reward: '' }] }))}
            >
              Add prize
            </Button>
          </div>
        </fieldset>

        <TextField
          label="Tracks"
          value={values.tracks}
          onChange={(e) => update('tracks', e.target.value)}
          error={errors.tracks}
          hint="Comma-separated, e.g. Indie, Startup."
          disabled={submitting}
        />
        <TextField
          label="Required technologies or integrations"
          value={values.requiredTechnologies}
          onChange={(e) => update('requiredTechnologies', e.target.value)}
          error={errors.requiredTechnologies}
          hint="Comma-separated, e.g. Fireworks Nexus."
          disabled={submitting}
        />
        <TextAreaField
          label="Eligibility (optional)"
          value={values.eligibility}
          onChange={(e) => update('eligibility', e.target.value)}
          error={errors.eligibility}
          disabled={submitting}
        />

        {mode === 'edit' && (
          <label className="flex items-center gap-3 text-sm text-warm-white">
            <input
              type="checkbox"
              checked={values.membershipClosed}
              onChange={(e) => update('membershipClosed', e.target.checked)}
              disabled={submitting}
              className="size-4 accent-orange"
            />
            Close membership (participants can’t join)
          </label>
        )}

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : mode === 'new' ? 'Create draft' : 'Save changes'}
          </Button>
          <ButtonRouteLink to="/admin/hackathons" variant="outline" size="md">
            Cancel
          </ButtonRouteLink>
        </div>
      </form>
    </Container>
  )
}
