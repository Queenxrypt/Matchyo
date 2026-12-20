import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { DISPLAY_NAME_MAX_LENGTH } from '../account/displayName'
import { useAuth } from '../auth/AuthContext'
import {
  hasErrors,
  PASSWORD_MIN_LENGTH,
  validateSignup,
  type FieldErrors,
  type SignupFields,
} from '../auth/validation'
import { AuthShell } from '../components/AuthShell'
import { Button } from '../components/Button'
import { FormAlert } from '../components/FormAlert'
import { Spinner } from '../components/Spinner'
import { TextField } from '../components/TextField'

export function SignupPage() {
  const { status, signUp } = useAuth()
  const location = useLocation()
  const [values, setValues] = useState<SignupFields>({
    displayName: '',
    email: '',
    password: '',
    confirmPassword: '',
  })
  const [errors, setErrors] = useState<FieldErrors<keyof SignupFields>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmationSentTo, setConfirmationSentTo] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const unconfigured = status === 'unconfigured'

  function update(field: keyof SignupFields, value: string) {
    setValues((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setFormError(null)

    const nextErrors = validateSignup(values)
    setErrors(nextErrors)
    if (hasErrors(nextErrors)) return

    setSubmitting(true)
    const result = await signUp(values.email, values.password, values.displayName)
    if (!result.ok) {
      setFormError(result.message)
      setSubmitting(false)
      return
    }
    if (result.needsEmailConfirmation) {
      setConfirmationSentTo(values.email.trim())
      setSubmitting(false)
    }
    // Otherwise the user is signed in and the route guard redirects them.
  }

  const footer = (
    <>
      Already have an account?{' '}
      <Link
        to="/login"
        state={location.state}
        className="font-semibold text-orange underline decoration-transparent underline-offset-4 transition-colors duration-200 hover:text-coral hover:decoration-current active:text-coral/80 motion-reduce:transition-none"
      >
        Log in
      </Link>
    </>
  )

  return (
    <AuthShell
      eyebrow="Get started"
      title="Find your people. Build together."
      intro="Create your Matchyo account. You’ll use it to join hackathons and meet compatible teammates."
      footer={footer}
    >
      {confirmationSentTo ? (
        <FormAlert tone="info">
          Check your inbox. We sent a confirmation link to <strong>{confirmationSentTo}</strong>.
          Follow it, then log in.
        </FormAlert>
      ) : (
        <form noValidate onSubmit={handleSubmit} className="space-y-5">
          {unconfigured && (
            <FormAlert>Accounts are unavailable because Supabase isn’t configured.</FormAlert>
          )}
          {formError && <FormAlert>{formError}</FormAlert>}

          <TextField
            label="Display name"
            name="displayName"
            autoComplete="nickname"
            maxLength={DISPLAY_NAME_MAX_LENGTH}
            hint="Shown to other participants. You can change it later."
            value={values.displayName}
            onChange={(event) => update('displayName', event.target.value)}
            error={errors.displayName}
            disabled={submitting}
          />
          <TextField
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            value={values.email}
            onChange={(event) => update('email', event.target.value)}
            error={errors.email}
            disabled={submitting}
          />
          <TextField
            label="Password"
            type="password"
            name="password"
            autoComplete="new-password"
            hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
            value={values.password}
            onChange={(event) => update('password', event.target.value)}
            error={errors.password}
            disabled={submitting}
          />
          <TextField
            label="Confirm password"
            type="password"
            name="confirmPassword"
            autoComplete="new-password"
            value={values.confirmPassword}
            onChange={(event) => update('confirmPassword', event.target.value)}
            error={errors.confirmPassword}
            disabled={submitting}
          />

          <Button type="submit" className="w-full" disabled={submitting || unconfigured}>
            {submitting ? (
              <>
                <Spinner className="size-4 text-ink" />
                Creating account…
              </>
            ) : (
              'Create account'
            )}
          </Button>
        </form>
      )}
    </AuthShell>
  )
}
