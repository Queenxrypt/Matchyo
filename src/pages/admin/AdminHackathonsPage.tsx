import { useCallback, useEffect, useState } from 'react'
import { Button, ButtonRouteLink } from '../../components/Button'
import { Container } from '../../components/Container'
import { FormAlert } from '../../components/FormAlert'
import { LoadingScreen } from '../../components/LoadingScreen'
import { listAllHackathons, setHackathonPublished } from '../../hackathons/api'
import { hackathonErrorMessage } from '../../hackathons/errors'
import { formatDateRange } from '../../hackathons/logic'
import type { Hackathon } from '../../hackathons/types'

/** Internal hackathon management. Reachable only by administrators (RequireAdmin). */
export function AdminHackathonsPage() {
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading')
  const [message, setMessage] = useState('')
  const [hackathons, setHackathons] = useState<Hackathon[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)

  const load = useCallback(
    async (initial = false) => {
      if (!initial) setPhase('loading')
      try {
        setHackathons(await listAllHackathons())
        setPhase('ready')
      } catch (error) {
        setMessage(hackathonErrorMessage(error))
        setPhase('error')
      }
    },
    [],
  )

  useEffect(() => {
    // Deliberate fetch-on-mount (see HackathonsPage).
    // oxlint-disable-next-line react/set-state-in-effect
    void load(true)
  }, [load])

  async function togglePublish(hackathon: Hackathon) {
    setBusyId(hackathon.id)
    setRowError(null)
    const result = await setHackathonPublished(hackathon.id, hackathon.status !== 'published')
    setBusyId(null)
    if (!result.ok) {
      setRowError(result.message)
      return
    }
    await load()
  }

  return (
    <Container className="py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Admin</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        Hackathon management
      </h1>
      <div className="mt-6">
        <ButtonRouteLink to="/admin/hackathons/new" variant="primary" size="sm">
          New hackathon
        </ButtonRouteLink>
      </div>

      {phase === 'loading' && <LoadingScreen label="Loading hackathons" />}
      {phase === 'error' && (
        <div className="mt-10 max-w-xl">
          <FormAlert>{message}</FormAlert>
          <div className="mt-4">
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        </div>
      )}
      {phase === 'ready' && hackathons.length === 0 && (
        <div className="mt-10 max-w-xl rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-8">
          <p className="text-warm-white/80">No hackathons yet. Create the first one.</p>
          <ButtonRouteLink to="/admin/hackathons/new" variant="primary" size="sm" className="mt-5">
            New hackathon
          </ButtonRouteLink>
        </div>
      )}
      {rowError && (
        <div className="mt-6 max-w-xl">
          <FormAlert>{rowError}</FormAlert>
        </div>
      )}
      {phase === 'ready' && hackathons.length > 0 && (
        <ul className="mt-8 space-y-4">
          {hackathons.map((hackathon) => {
            const dates = formatDateRange(
              hackathon.starts_at,
              hackathon.ends_at,
              hackathon.timezone ?? undefined,
            )
            const published = hackathon.status === 'published'
            return (
              <li
                key={hackathon.id}
                className="flex flex-col gap-4 rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="truncate text-lg font-semibold text-warm-white">{hackathon.name}</h2>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        published
                          ? 'border-orange/60 bg-orange/15 text-orange'
                          : 'border-warm-white/15 bg-warm-white/5 text-grey'
                      }`}
                    >
                      {published ? 'Published' : 'Draft'}
                    </span>
                    {hackathon.membership_closed && (
                      <span className="rounded-full border border-warm-white/15 bg-warm-white/5 px-2.5 py-0.5 text-xs text-grey">
                        Membership closed
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm text-grey">
                    /hackathons/{hackathon.slug}
                    {dates ? ` · ${dates}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <ButtonRouteLink to={`/admin/hackathons/${hackathon.id}/edit`} variant="outline" size="sm">
                    Edit
                  </ButtonRouteLink>
                  <Button
                    variant={published ? 'outline' : 'primary'}
                    size="sm"
                    onClick={() => void togglePublish(hackathon)}
                    disabled={busyId === hackathon.id}
                  >
                    {busyId === hackathon.id ? 'Saving…' : published ? 'Unpublish' : 'Publish'}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Container>
  )
}
