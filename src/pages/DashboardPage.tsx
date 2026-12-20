import { useState, type FormEvent } from 'react'
import { DISPLAY_NAME_MAX_LENGTH, validateDisplayName } from '../account/displayName'
import { useMyDisplayName } from '../account/useMyDisplayName'
import { useAuth } from '../auth/AuthContext'
import { Button, ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { SignOutButton } from '../components/SignOutButton'
import { TextField } from '../components/TextField'

/** Add or edit the account display name. */
function DisplayNameForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: string
  onSave: (name: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onCancel?: () => void
}) {
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const invalid = validateDisplayName(value)
    setError(invalid)
    if (invalid) return
    setSaving(true)
    try {
      const result = await onSave(value)
      if (!result.ok) setError(result.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
      <TextField
        label="Display name"
        name="displayName"
        autoComplete="nickname"
        maxLength={DISPLAY_NAME_MAX_LENGTH}
        hint="Shown to other participants in the hackathons you join. Don’t use your email address."
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          if (error) setError(undefined)
        }}
        error={error}
        disabled={saving}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="primary" size="sm" disabled={saving}>
          {saving ? 'Saving…' : 'Save name'}
        </Button>
        {onCancel && (
          <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}

/** The account card: the display name is the account's identity; email stays private. */
function AccountCard() {
  const { user } = useAuth()
  const { state, save, reload } = useMyDisplayName(user)
  const [editing, setEditing] = useState(false)

  let body
  if (state.phase === 'loading') {
    body = <p className="mt-5 text-sm text-grey">Loading your account…</p>
  } else if (state.phase === 'error') {
    body = (
      <div className="mt-5 space-y-3">
        <FormAlert>Couldn’t load your display name.</FormAlert>
        <Button variant="outline" size="sm" onClick={reload}>
          Try again
        </Button>
      </div>
    )
  } else if (!state.displayName) {
    body = (
      <>
        <p className="mt-4 text-sm leading-relaxed text-warm-white/75">
          Add a display name so teammates in your hackathons know who you are.
        </p>
        <DisplayNameForm initial="" onSave={save} />
      </>
    )
  } else if (editing) {
    body = (
      <DisplayNameForm
        initial={state.displayName}
        onSave={async (name) => {
          const result = await save(name)
          if (result.ok) setEditing(false)
          return result
        }}
        onCancel={() => setEditing(false)}
      />
    )
  } else {
    body = (
      <dl className="mt-5 text-sm">
        <dt className="text-grey">Display name</dt>
        <dd className="mt-1 flex flex-wrap items-center gap-3">
          <span className="text-xl font-semibold break-words text-warm-white">{state.displayName}</span>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            Edit name
          </Button>
        </dd>
      </dl>
    )
  }

  return (
    <section
      aria-labelledby="account-heading"
      className="rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 sm:p-8"
    >
      <h2 id="account-heading" className="text-lg font-semibold text-warm-white">
        Your account
      </h2>
      {body}
      <div className="mt-8">
        <SignOutButton variant="outline" size="sm" />
      </div>
    </section>
  )
}

/**
 * Signed-in landing screen: the account's display name (its public identity
 * on Matchyo) and the way into hackathons. The email address is used only for
 * signing in and is not shown here.
 */
export function DashboardPage() {
  return (
    <Container className="py-16 sm:py-24">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Dashboard</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        You’re signed in.
      </h1>

      <div className="mt-10 grid max-w-4xl gap-6 lg:grid-cols-2">
        <AccountCard />

        <section
          aria-labelledby="hackathons-heading"
          className="rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 sm:p-8"
        >
          <h2 id="hackathons-heading" className="text-lg font-semibold text-warm-white">
            Hackathons
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-warm-white/75">
            Browse hackathons and join the ones you’re building in. Each one has its own teammate
            pool.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <ButtonRouteLink to="/hackathons" variant="primary" size="sm">
              Browse hackathons
            </ButtonRouteLink>
            <ButtonRouteLink to="/my-hackathons" variant="outline" size="sm">
              My hackathons
            </ButtonRouteLink>
          </div>
        </section>
      </div>
    </Container>
  )
}
