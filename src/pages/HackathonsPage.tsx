import { useCallback, useEffect, useState } from 'react'
import { Button, ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { HackathonCard } from '../components/HackathonCard'
import { LoadingScreen } from '../components/LoadingScreen'
import { useAuth } from '../auth/AuthContext'
import { listPublishedHackathons } from '../hackathons/api'
import { hackathonErrorMessage } from '../hackathons/errors'
import type { Hackathon } from '../hackathons/types'

/**
 * Hackathon discovery. Published listings are public; drafts never appear here.
 * Every field shown comes from real admin-entered data — nothing is fabricated.
 */
export function HackathonsPage() {
  const { status } = useAuth()
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading')
  const [message, setMessage] = useState('')
  const [hackathons, setHackathons] = useState<Hackathon[]>([])

  const load = useCallback(
    async (initial = false) => {
      // On first mount the state is already 'loading'; only retries show it again.
      if (!initial) setPhase('loading')
      try {
        setHackathons(await listPublishedHackathons())
        setPhase('ready')
      } catch (error) {
        setMessage(hackathonErrorMessage(error))
        setPhase('error')
      }
    },
    [],
  )

  useEffect(() => {
    // Deliberate fetch-on-mount: page data comes from Supabase, so the state
    // updates happen inside `load` after the request resolves.
    // oxlint-disable-next-line react/set-state-in-effect
    void load(true)
  }, [load])

  return (
    <Container className="py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Discover</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">Hackathons</h1>
      <p className="mt-5 max-w-2xl text-lg leading-relaxed text-warm-white/80">
        Hackathons curated by the Matchyo team. Open one to see dates, deadlines, prizes and how to
        join the teammate pool.
      </p>
      {status === 'authenticated' && (
        <p className="mt-4 text-sm text-grey">
          Looking for the ones you’ve joined?{' '}
          <ButtonRouteLink to="/my-hackathons" variant="outline" size="sm">
            My hackathons
          </ButtonRouteLink>
        </p>
      )}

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
          <p className="text-warm-white/80">No hackathons are listed yet. Check back soon.</p>
          {status !== 'authenticated' && (
            <ButtonRouteLink to="/signup" variant="primary" size="sm" className="mt-5">
              Create an account
            </ButtonRouteLink>
          )}
        </div>
      )}
      {phase === 'ready' && hackathons.length > 0 && (
        <ul className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {hackathons.map((hackathon) => (
            <li key={hackathon.id} className="flex">
              <HackathonCard hackathon={hackathon} className="w-full" />
            </li>
          ))}
        </ul>
      )}
    </Container>
  )
}
