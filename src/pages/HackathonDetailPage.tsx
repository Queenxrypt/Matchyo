import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Button, ButtonLink, ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { LoadingScreen } from '../components/LoadingScreen'
import { Spinner } from '../components/Spinner'
import { getHackathonBySlug, getMyMembership, joinHackathon } from '../hackathons/api'
import { loadMyInterviewByMembership } from '../interviews/api'
import type { Interview, ParticipantProfile } from '../interviews/types'
import { hackathonErrorMessage } from '../hackathons/errors'
import {
  formatDateTime,
  formatDateRange,
  JOINABILITY_MESSAGE,
  joinabilityOf,
  localTimeZone,
} from '../hackathons/logic'
import type { Hackathon, HackathonMembership } from '../hackathons/types'

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full border border-burgundy/80 bg-burgundy/20 px-2.5 py-1 text-sm text-warm-white/85">
      {children}
    </span>
  )
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-widest text-grey uppercase">{label}</dt>
      <dd className="mt-1.5 text-[0.95rem] text-warm-white">{children}</dd>
    </div>
  )
}

/** Event-local time, with the viewer's own time added when it differs. */
function TimeWithLocal({ iso, timeZone }: { iso: string; timeZone?: string | null }) {
  const zone = timeZone ?? undefined
  const sameZone = (zone ?? localTimeZone()) === localTimeZone()
  return (
    <>
      {formatDateTime(iso, zone)}
      {!sameZone && (
        <>
          {' '}
          <span className="text-grey">({formatDateTime(iso)} your time)</span>
        </>
      )}
    </>
  )
}

/** Next-step CTA for a member: interview, profile review, or matching once the profile is confirmed. */
function InterviewFlowActions({
  slug,
  state,
}: {
  slug: string
  state: { interview: Interview | null; profile: ParticipantProfile | null } | null
}) {
  if (!state) return null
  if (state.profile?.status === 'confirmed') {
    return (
      <div className="space-y-2">
        <span className="inline-flex items-center rounded-full border border-orange/60 bg-orange/15 px-2.5 py-0.5 text-xs font-medium text-orange">
          Profile confirmed
        </span>
        <div className="flex flex-wrap gap-2">
          <ButtonRouteLink to={`/hackathons/${slug}/matches`} variant="primary" size="sm">
            Find teammates
          </ButtonRouteLink>
          <ButtonRouteLink to={`/hackathons/${slug}/profile`} variant="outline" size="sm">
            View your profile
          </ButtonRouteLink>
        </div>
      </div>
    )
  }
  if (state.interview?.status === 'completed') {
    return (
      <div className="space-y-2">
        <div>
          <ButtonRouteLink to={`/hackathons/${slug}/profile`} variant="primary" size="sm">
            Review your profile
          </ButtonRouteLink>
        </div>
        <p className="text-xs leading-relaxed text-grey">
          Confirm your profile to become eligible for teammate matching.
        </p>
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <div>
        <ButtonRouteLink to={`/hackathons/${slug}/interview`} variant="primary" size="sm">
          {state.interview ? 'Resume your interview' : 'Start your interview'}
        </ButtonRouteLink>
      </div>
      <p className="text-xs leading-relaxed text-grey">
        A short interview builds your profile for this hackathon.
      </p>
    </div>
  )
}

/**
 * Public details for one hackathon. Drafts are invisible here (RLS), so a draft
 * slug looks like "not found" to everyone except admins loading their own copy.
 */
export function HackathonDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const { status, user } = useAuth()
  const location = useLocation()

  const [phase, setPhase] = useState<'loading' | 'error' | 'missing' | 'ready'>('loading')
  const [message, setMessage] = useState('')
  const [hackathon, setHackathon] = useState<Hackathon | null>(null)

  const [membership, setMembership] = useState<HackathonMembership | null>(null)
  const [interviewState, setInterviewState] = useState<{
    interview: Interview | null
    profile: ParticipantProfile | null
  } | null>(null)
  const [busy, setBusy] = useState<'join' | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  // Bumped whenever this page's membership changes locally, so an older
  // in-flight getMyMembership response can't overwrite a just-completed join.
  const membershipEpoch = useRef(0)

  const load = useCallback(
    async (initial = false) => {
      if (!slug) return
      if (!initial) setPhase('loading')
      try {
        const found = await getHackathonBySlug(slug)
        if (!found) {
          setPhase('missing')
          return
        }
        setHackathon(found)
        setPhase('ready')
      } catch (error) {
        setMessage(hackathonErrorMessage(error))
        setPhase('error')
      }
    },
    [slug],
  )

  useEffect(() => {
    // Deliberate fetch-on-mount (see HackathonsPage).
    // oxlint-disable-next-line react/set-state-in-effect
    void load(true)
  }, [load])

  // The viewer's own membership, refreshed whenever the session or hackathon changes.
  // When the viewer isn't signed in, the page unmounts via the route guard, so
  // no reset is needed here.
  useEffect(() => {
    if (!hackathon || status !== 'authenticated' || !user) return
    const epoch = ++membershipEpoch.current
    let cancelled = false
    getMyMembership(hackathon.id, user.id)
      .then((row) => {
        if (!cancelled && membershipEpoch.current === epoch) setMembership(row)
      })
      .catch(() => {
        if (!cancelled && membershipEpoch.current === epoch) setMembership(null)
      })
    return () => {
      cancelled = true
    }
  }, [hackathon, status, user])

  // The member's own interview/profile status (RLS reads) for the next-step CTA.
  useEffect(() => {
    if (!membership) return
    let cancelled = false
    // Deliberate fetch-on-membership (see HackathonsPage).
    // oxlint-disable-next-line react/set-state-in-effect
    void loadMyInterviewByMembership(membership.id)
      .then((state) => {
        if (!cancelled) setInterviewState(state)
      })
      .catch(() => {
        if (!cancelled) setInterviewState(null)
      })
    return () => {
      cancelled = true
    }
  }, [membership])

  async function handleJoin() {
    if (!hackathon || !user || busy) return
    setBusy('join')
    setActionError(null)
    setActionMessage(null)
    const result = await joinHackathon(hackathon.id, user.id)
    setBusy(null)
    if (result.ok) {
      membershipEpoch.current++
      setMembership(result.membership ?? null)
      setActionMessage('You’ve joined this hackathon. Your teammates can find you in its pool.')
    } else {
      setActionError(result.message)
    }
  }

  if (phase === 'loading') return <LoadingScreen label="Loading hackathon" />

  if (phase === 'error')
    return (
      <Container className="py-14 sm:py-20">
        <p className="text-sm font-semibold tracking-widest text-orange uppercase">Hackathon</p>
        <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
          Couldn’t load this hackathon
        </h1>
        <div className="mt-8 max-w-xl">
          <FormAlert>{message}</FormAlert>
          <div className="mt-4">
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        </div>
      </Container>
    )

  if (phase === 'missing' || !hackathon)
    return (
      <Container className="py-14 sm:py-20">
        <p className="text-sm font-semibold uppercase tracking-widest text-orange">404</p>
        <h1 className="mt-3 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
          Hackathon not found
        </h1>
        <p className="mt-4 max-w-md text-warm-white/70">
          This hackathon doesn’t exist or isn’t listed.
        </p>
        <ButtonRouteLink to="/hackathons" variant="primary" className="mt-8">
          Browse hackathons
        </ButtonRouteLink>
      </Container>
    )

  const zone = hackathon.timezone ?? undefined
  const dates = formatDateRange(hackathon.starts_at, hackathon.ends_at, zone)
  const joinability = joinabilityOf(hackathon)

  return (
    <Container className="grid gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
      <div>
        <p className="text-sm font-semibold tracking-widest text-grey uppercase">{hackathon.organiser}</p>
        <h1 className="mt-4 text-4xl leading-[1.05] font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
          {hackathon.name}
        </h1>

        <dl className="mt-8 grid gap-6 rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 sm:grid-cols-2 sm:p-8">
          {dates && <MetaItem label="Event dates">{dates}</MetaItem>}
          {hackathon.registration_deadline && (
            <MetaItem label="Applications close">
              <TimeWithLocal iso={hackathon.registration_deadline} timeZone={hackathon.timezone} />
            </MetaItem>
          )}
          {hackathon.submission_deadline && (
            <MetaItem label="Submissions close">
              <TimeWithLocal iso={hackathon.submission_deadline} timeZone={hackathon.timezone} />
            </MetaItem>
          )}
          {hackathon.prize_pool && <MetaItem label="Prizes">{hackathon.prize_pool}</MetaItem>}
        </dl>

        <section aria-labelledby="about-heading" className="mt-10">
          <h2 id="about-heading" className="text-2xl font-semibold text-warm-white">
            About
          </h2>
          <p className="mt-4 max-w-3xl leading-relaxed text-warm-white/85">{hackathon.description}</p>
        </section>

        {hackathon.tracks.length > 0 && (
          <section aria-labelledby="tracks-heading" className="mt-10">
            <h2 id="tracks-heading" className="text-2xl font-semibold text-warm-white">
              Tracks
            </h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {hackathon.tracks.map((track) => (
                <li key={track}>
                  <Chip>{track}</Chip>
                </li>
              ))}
            </ul>
          </section>
        )}

        {hackathon.required_technologies.length > 0 && (
          <section aria-labelledby="tech-heading" className="mt-10">
            <h2 id="tech-heading" className="text-2xl font-semibold text-warm-white">
              Required technologies
            </h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {hackathon.required_technologies.map((tech) => (
                <li key={tech}>
                  <Chip>{tech}</Chip>
                </li>
              ))}
            </ul>
          </section>
        )}

        {hackathon.eligibility && (
          <section aria-labelledby="eligibility-heading" className="mt-10">
            <h2 id="eligibility-heading" className="text-2xl font-semibold text-warm-white">
              Eligibility
            </h2>
            <p className="mt-4 max-w-3xl leading-relaxed text-warm-white/85">{hackathon.eligibility}</p>
          </section>
        )}

        {hackathon.prizes && hackathon.prizes.length > 0 && (
          <section aria-labelledby="prizes-heading" className="mt-10">
            <h2 id="prizes-heading" className="text-2xl font-semibold text-warm-white">
              Prize breakdown
            </h2>
            <ul className="mt-4 max-w-3xl divide-y divide-warm-white/10 rounded-2xl border border-burgundy/70">
              {hackathon.prizes.map((prize, index) => (
                <li key={`${prize.place}-${index}`} className="flex items-baseline justify-between gap-4 px-5 py-3.5">
                  <span className="text-warm-white">{prize.place}</span>
                  <span className="text-right text-orange">{prize.reward}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="official-heading" className="mt-10">
          <h2 id="official-heading" className="sr-only">
            Official page
          </h2>
          <ButtonLink variant="outline" href={hackathon.official_url} target="_blank" rel="noopener noreferrer">
            Official hackathon page ↗
          </ButtonLink>
        </section>
      </div>

      <aside aria-labelledby="join-heading" className="lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 sm:p-8">
          <h2 id="join-heading" className="text-xl font-semibold text-warm-white">
            Join this hackathon
          </h2>

          <div className="mt-4 space-y-4">
            {actionMessage && <FormAlert tone="info">{actionMessage}</FormAlert>}
            {actionError && <FormAlert>{actionError}</FormAlert>}

            {membership ? (
              <>
                <p className="text-sm text-warm-white/85">
                  You’ve joined this hackathon
                  {membership.joined_at ? ` on ${formatDateTime(membership.joined_at)}` : ''}.
                </p>
                <InterviewFlowActions slug={hackathon.slug} state={interviewState} />
              </>
            ) : status !== 'authenticated' ? (
              <>
                <p className="text-sm text-warm-white/70">Sign in to join this hackathon's teammate pool.</p>
                <ButtonRouteLink to="/login" state={{ from: location.pathname }} variant="primary">
                  Log in to join
                </ButtonRouteLink>
              </>
            ) : joinability !== 'open' ? (
              <p className="text-sm text-warm-white/70">{JOINABILITY_MESSAGE[joinability]}</p>
            ) : (
              <>
                <p className="text-sm text-warm-white/70">
                  Joining adds you to this hackathon's teammate pool on Matchyo.
                </p>
                <Button variant="primary" onClick={handleJoin} disabled={busy !== null}>
                  {busy === 'join' ? (
                    <>
                      <Spinner className="size-4 text-ink" />
                      Joining…
                    </>
                  ) : (
                    'Join hackathon'
                  )}
                </Button>
              </>
            )}

            <p className="border-t border-warm-white/10 pt-4 text-xs leading-relaxed text-grey">
              Joining on Matchyo does not register you with the organiser. You must still register on
              the official hackathon page.
            </p>

            <p className="text-xs text-grey">
              Browse more in{' '}
              <Link
                to="/hackathons"
                className="text-orange underline decoration-transparent underline-offset-4 transition-colors duration-200 hover:text-coral hover:decoration-current active:text-coral/80 motion-reduce:transition-none"
              >
                hackathon discovery
              </Link>
              .
            </p>
          </div>
        </div>
      </aside>
    </Container>
  )
}
