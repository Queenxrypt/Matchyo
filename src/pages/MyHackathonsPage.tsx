import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { Button, ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { HackathonCard } from '../components/HackathonCard'
import { LoadingScreen } from '../components/LoadingScreen'
import { listMyHackathons } from '../hackathons/api'
import { hackathonErrorMessage } from '../hackathons/errors'
import { formatDateTime } from '../hackathons/logic'
import type { MyHackathon } from '../hackathons/types'

/** The next step for this membership: interview, profile review, or teammate matching once confirmed. */
function nextStepCta(item: MyHackathon): { to: string; label: string; primary: boolean } {
  const slug = item.hackathon.slug
  if (item.profile?.status === 'confirmed') {
    return { to: `/hackathons/${slug}/matches`, label: 'Find teammates', primary: true }
  }
  if (item.interview?.status === 'completed') {
    return { to: `/hackathons/${slug}/profile`, label: 'Review your profile', primary: true }
  }
  return {
    to: `/hackathons/${slug}/interview`,
    label: item.interview ? 'Resume interview' : 'Start interview',
    primary: true,
  }
}

/** The hackathons the signed-in participant has joined. */
export function MyHackathonsPage() {
  const { user } = useAuth()
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading')
  const [message, setMessage] = useState('')
  const [items, setItems] = useState<MyHackathon[]>([])

  const load = useCallback(
    async (initial = false) => {
      if (!user) return
      if (!initial) setPhase('loading')
      try {
        setItems(await listMyHackathons(user.id))
        setPhase('ready')
      } catch (error) {
        setMessage(hackathonErrorMessage(error))
        setPhase('error')
      }
    },
    [user],
  )

  useEffect(() => {
    // Deliberate fetch-on-mount (see HackathonsPage).
    // oxlint-disable-next-line react/set-state-in-effect
    void load(true)
  }, [load])

  return (
    <Container className="py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Your events</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">My hackathons</h1>
      <p className="mt-5 max-w-2xl text-lg leading-relaxed text-warm-white/80">
        Hackathons you’ve joined on Matchyo. Each one has its own teammate pool.
      </p>

      {phase === 'loading' && <LoadingScreen label="Loading your hackathons" />}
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
      {phase === 'ready' && items.length === 0 && (
        <div className="mt-10 max-w-xl rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-8">
          <p className="text-warm-white/80">You haven’t joined any hackathons yet.</p>
          <ButtonRouteLink to="/hackathons" variant="primary" size="sm" className="mt-5">
            Browse hackathons
          </ButtonRouteLink>
        </div>
      )}
      {phase === 'ready' && items.length > 0 && (
        <ul className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => {
            const cta = nextStepCta(item)
            return (
              <li key={item.membership.id} className="flex flex-col gap-2">
                <HackathonCard hackathon={item.hackathon} joined className="w-full" />
                <p className="px-2 text-xs text-grey">
                  Joined {formatDateTime(item.membership.joined_at)}
                </p>
                <div className="px-2">
                  <ButtonRouteLink to={cta.to} variant={cta.primary ? 'primary' : 'outline'} size="sm">
                    {cta.label}
                  </ButtonRouteLink>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Container>
  )
}
