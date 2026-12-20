import { Link, useParams } from 'react-router-dom'
import { ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { LoadingScreen } from '../components/LoadingScreen'
import { MatchesStatePanel, ScoreBadge, TagList } from '../matching/MatchParts'
import { candidateName, type Match } from '../matching/types'
import { useMatches } from '../matching/useMatches'

/** Below this many recommendations, the page explains that more will appear later. */
const FEW_MATCHES = 3

function MatchCard({ match, slug, top }: { match: Match; slug: string; top: boolean }) {
  const name = candidateName(match.candidate)
  return (
    <li
      className={`flex flex-col rounded-3xl border p-5 sm:p-6 ${
        top
          ? 'border-orange/70 bg-linear-to-b from-[#2a1512] to-ink'
          : 'border-burgundy/70 bg-linear-to-b from-[#211315] to-ink'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          {top && (
            <p className="mb-2 inline-flex rounded-full border border-orange/60 bg-orange/15 px-2.5 py-0.5 text-xs font-semibold text-orange">
              Top match
            </p>
          )}
          <h2 className="text-xl font-bold tracking-[-0.02em] break-words text-warm-white">{name}</h2>
        </div>
        <ScoreBadge match={match} />
      </div>

      <div className="mt-5 space-y-4">
        <TagList label="Preferred roles" items={match.candidate.preferredRoles} />
        <TagList label="Relevant skills" items={match.relevantSkills} />
        <TagList label="Project interests" items={match.candidate.projectInterests} />
      </div>

      <div className="mt-5">
        <p className="text-xs font-semibold tracking-widest text-grey uppercase">Why this match</p>
        <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-warm-white/85">
          {match.reasons.map((reason) => (
            <li key={reason} className="flex gap-2">
              <span aria-hidden="true" className="text-orange">
                •
              </span>
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 pt-1 sm:mt-auto">
        <ButtonRouteLink
          to={`/hackathons/${slug}/matches/${match.candidate.profileId}`}
          variant={top ? 'primary' : 'outline'}
          size="sm"
          aria-label={`View ${name}’s matching profile`}
        >
          View profile
        </ButtonRouteLink>
      </div>
    </li>
  )
}

/**
 * Teammate recommendations for one hackathon. Only other participants of the
 * same hackathon with confirmed profiles appear (enforced by the server and
 * database); scores are deterministic and every reason comes from the two
 * profiles. No demo or placeholder participants are ever shown.
 */
export function MatchesPage() {
  const { slug } = useParams<{ slug: string }>()
  const { state, reload } = useMatches(slug)

  if (state.phase === 'loading') return <LoadingScreen label="Finding teammates" />

  const data = state.phase === 'ready' ? state.data : null
  const eventName = data?.hackathon.name

  return (
    <Container className="max-w-5xl py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Teammates</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        Recommended teammates
      </h1>
      <p className="mt-5 max-w-2xl leading-relaxed text-warm-white/80">
        {eventName ? (
          <>
            People in <span className="text-warm-white">{eventName}</span> whose confirmed profiles
            fit yours, strongest first.
          </>
        ) : (
          'People in this hackathon whose confirmed profiles fit yours, strongest first.'
        )}{' '}
        Scores are calculated from both profiles: skills, interests, goals, roles, experience and
        teammate preferences.
      </p>

      <MatchesStatePanel
        slug={slug}
        error={state.phase === 'error' ? state.message : null}
        data={data}
        onRetry={reload}
      />

      {data?.state === 'ready' && data.matches.length === 0 && (
        <div className="mt-8 max-w-xl space-y-4">
          <FormAlert tone="info">
            No other participants in this hackathon have confirmed their profiles yet. Recommendations
            will appear here as people complete their interviews and confirm their profiles.
          </FormAlert>
          <div>
            <ButtonRouteLink to={`/hackathons/${data.hackathon.slug}`} variant="outline" size="sm">
              Back to the hackathon
            </ButtonRouteLink>
          </div>
        </div>
      )}

      {data?.state === 'ready' && data.matches.length > 0 && (
        <>
          {data.matches.length < FEW_MATCHES && (
            <div className="mt-8 max-w-xl">
              <FormAlert tone="info">
                {data.matches.length === 1
                  ? `There’s ${data.matches.length} other participant with a confirmed profile in this hackathon so far.`
                  : `There are ${data.matches.length} other participants with confirmed profiles in this hackathon so far.`}{' '}
                More teammates will appear here as more people complete their profiles.
              </FormAlert>
            </div>
          )}
          <p className="mt-8 text-sm text-grey">
            {data.matches.length} recommendation{data.matches.length === 1 ? '' : 's'} ·{' '}
            <Link
              to={`/hackathons/${data.hackathon.slug}/profile`}
              className="text-warm-white underline decoration-transparent underline-offset-4 transition-colors duration-200 hover:text-orange hover:decoration-current active:text-coral motion-reduce:transition-none"
            >
              Your profile
            </Link>
          </p>
          <ol className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2" aria-label="Recommended teammates">
            {data.matches.map((match, index) => (
              <MatchCard key={match.candidate.profileId} match={match} slug={data.hackathon.slug} top={index === 0} />
            ))}
          </ol>
        </>
      )}
    </Container>
  )
}
