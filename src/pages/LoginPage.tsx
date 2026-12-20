import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { hasErrors, validateLogin, type FieldErrors, type LoginFields } from '../auth/validation'
import { AuthShell } from '../components/AuthShell'
import { Button } from '../components/Button'
import { FormAlert } from '../components/FormAlert'
import { Spinner } from '../components/Spinner'
import { TextField } from '../components/TextField'

export function LoginPage() {
  const { status, signIn } = useAuth()
  const location = useLocation()
  const [values, setValues] = useState<LoginFields>({ email: '', password: '' })
  const [errors, setErrors] = useState<FieldErrors<keyof LoginFields>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const unconfigured = status === 'unconfigured'

  function update(field: keyof LoginFields, value: string) {
    setValues((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setFormError(null)

    const nextErrors = validateLogin(values)
    setErrors(nextErrors)
    if (hasErrors(nextErrors)) return

    setSubmitting(true)
    const result = await signIn(values.email, values.password)
    // On success the auth state changes and the route guard redirects the user.
    if (!result.ok) {
      setFormError(result.message)
      setSubmitting(false)
    }
  }

  return (
    <AuthShell
      eyebrow="Log in"
      title="Welcome back."
      intro="Log in to pick up where you left off with your hackathons and teammates."
      footer={
        <>
          New to Matchyo?{' '}
          <Link
            to="/signup"
            state={location.state}
            className="font-semibold text-orange underline decoration-transparent underline-offset-4 transition-colors duration-200 hover:text-coral hover:decoration-current active:text-coral/80 motion-reduce:transition-none"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-5">
        {unconfigured && (
          <FormAlert>Accounts are unavailable because Supabase isn’t configured.</FormAlert>
        )}
        {formError && <FormAlert>{formError}</FormAlert>}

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
          autoComplete="current-password"
          value={values.password}
          onChange={(event) => update('password', event.target.value)}
          error={errors.password}
          disabled={submitting}
        />

        <Button type="submit" className="w-full" disabled={submitting || unconfigured}>
          {submitting ? (
            <>
              <Spinner className="size-4 text-ink" />
              Logging in…
            </>
          ) : (
            'Log in'
          )}
        </Button>
      </form>
    </AuthShell>
  )
}
