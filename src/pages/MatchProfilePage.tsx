import { useParams } from 'react-router-dom'
import { ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { LoadingScreen } from '../components/LoadingScreen'
import { MatchesStatePanel, ScoreBadge, TagList } from '../matching/MatchParts'
import { candidateName, type Match } from '../matching/types'
import { useMatches } from '../matching/useMatches'

function TextSection({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-widest text-grey uppercase">{label}</p>
      <p className={`mt-2 text-sm leading-relaxed whitespace-pre-line ${text.trim() ? 'text-warm-white/90' : 'text-grey'}`}>
        {text.trim() || 'Not provided'}
      </p>
    </div>
  )
}

function Breakdown({ match }: { match: Match }) {
  return (
    <section className="mt-8 rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-5 sm:p-6">
      <h2 className="text-lg font-bold text-warm-white">How the score is calculated</h2>
      <ul className="mt-4 space-y-4">
        {match.dimensions.map((dimension) => (
          <li key={dimension.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium text-warm-white">{dimension.label}</span>
              <span className="shrink-0 text-grey">
                {dimension.points} / {dimension.maxPoints}
              </span>
            </div>
            <div
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-warm-white/10"
              role="progressbar"
              aria-label={dimension.label}
              aria-valuemin={0}
              aria-valuemax={dimension.maxPoints}
              aria-valuenow={dimension.points}
            >
              <div
                className="h-full rounded-full bg-orange"
                style={{ width: `${Math.round((dimension.points / dimension.maxPoints) * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-warm-white/75">
              {dimension.available ? dimension.explanation : `Not enough information — ${dimension.explanation}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * One recommended participant's matching profile: their confirmed profile
 * fields and the full score breakdown. Reachable only for participants who
 * appear in your own recommendations for this hackathon — the data comes from
 * the same eligibility-enforcing endpoint, never a direct profile query.
 */
export function MatchProfilePage() {
  const { slug, profileId } = useParams<{ slug: string; profileId: string }>()
  const { state, reload } = useMatches(slug)

  if (state.phase === 'loading') return <LoadingScreen label="Loading profile" />

  const data = state.phase === 'ready' ? state.data : null
  const match = data?.state === 'ready' ? data.matches.find((m) => m.candidate.profileId === profileId) : undefined
  const backTo = `/hackathons/${slug ?? ''}/matches`

  return (
    <Container className="max-w-3xl py-14 sm:py-20">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Matching profile</p>

      {!match ? (
        <>
          <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
            Teammate profile
          </h1>
          <MatchesStatePanel
            slug={slug}
            error={state.phase === 'error' ? state.message : null}
            data={data}
            onRetry={reload}
          />
          {data?.state === 'ready' && (
            <div className="mt-8 max-w-xl space-y-4">
              <FormAlert tone="info">This participant isn’t in your recommendations for this hackathon.</FormAlert>
              <div>
                <ButtonRouteLink to={backTo} variant="outline" size="sm">
                  Back to recommendations
                </ButtonRouteLink>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-6">
            <h1 className="min-w-0 text-4xl font-bold tracking-[-0.03em] break-words text-warm-white sm:text-5xl">
              {candidateName(match.candidate)}
            </h1>
            <ScoreBadge match={match} large />
          </div>
          <p className="mt-3 text-sm text-grey">
            A participant in {data?.hackathon.name}. Contact details aren’t shared on Matchyo profiles.
          </p>

          <section className="mt-8">
            <h2 className="text-lg font-bold text-warm-white">Why this match</h2>
            <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-warm-white/85">
              {match.reasons.map((reason) => (
                <li key={reason} className="flex gap-2">
                  <span aria-hidden="true" className="text-orange">
                    •
                  </span>
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-8 space-y-5">
            <h2 className="text-lg font-bold text-warm-white">Profile</h2>
            <TagList label="Preferred roles" items={match.candidate.preferredRoles} />
            <TagList label="Skills" items={match.candidate.skills} />
            <TagList label="Project interests" items={match.candidate.projectInterests} />
            <TextSection label="Building experience" text={match.candidate.experienceSummary} />
            <TextSection label="Hackathon goal" text={match.candidate.hackathonGoal} />
            <TextSection label="Looking for in teammates" text={match.candidate.teammatePreferences} />
          </section>

          <Breakdown match={match} />

          <div className="mt-8">
            <ButtonRouteLink to={backTo} variant="outline" size="sm">
              Back to recommendations
            </ButtonRouteLink>
          </div>
        </>
      )}
    </Container>
  )
}
