import { useParams } from 'react-router-dom'
import { ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { FormAlert } from '../components/FormAlert'
import { LoadingScreen } from '../components/LoadingScreen'
import { MatchesStatePanel, ScoreBadge, TagList } from '../matching/MatchParts'
import { candidateName } from '../matching/types'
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

/**
 * One recommended participant's matching profile: their confirmed profile
 * fields, overall score, match category and the short reasons for the match.
 * The per-category scoring breakdown is internal and is not shown here.
 * Reachable only for participants who appear in your own recommendations for
 * this hackathon — the data comes from the same eligibility-enforcing
 * endpoint, never a direct profile query.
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
