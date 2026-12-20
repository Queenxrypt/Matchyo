import type { ReactNode } from 'react'
import { Button, ButtonRouteLink } from '../components/Button'
import { FormAlert } from '../components/FormAlert'
import type { Match, MatchesResponse } from './types'

/** Shared presentation pieces for the matches list and match profile pages. */

const TIER_LABELS: Record<Match['tier'], string> = {
  strong: 'Strong match',
  good: 'Good match',
  possible: 'Possible match',
}

/** The compatibility score, readable as a whole by assistive technology. */
export function ScoreBadge({ match, large = false }: { match: Match; large?: boolean }) {
  return (
    <div
      className="shrink-0 text-right"
      aria-label={`Compatibility score ${match.score} out of 100, ${TIER_LABELS[match.tier].toLowerCase()}`}
      role="img"
    >
      <p className={`font-bold tracking-[-0.03em] text-warm-white ${large ? 'text-5xl' : 'text-4xl'}`}>
        {match.score}
        <span className="text-base font-medium text-grey">/100</span>
      </p>
      <p className={`mt-1 text-xs font-semibold tracking-wider uppercase ${match.tier === 'strong' ? 'text-orange' : 'text-grey'}`}>
        {TIER_LABELS[match.tier]}
      </p>
    </div>
  )
}

/** A labelled group of short tags; renders "Not provided" when empty (never invented). */
export function TagList({ label, items, emptyText = 'Not provided' }: { label: string; items: string[]; emptyText?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-widest text-grey uppercase">{label}</p>
      {items.length > 0 ? (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={label}>
          {items.map((item) => (
            <li
              key={item}
              className="inline-flex items-center rounded-full border border-burgundy/80 bg-burgundy/20 px-2.5 py-1 text-sm text-warm-white/85"
            >
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-grey">{emptyText}</p>
      )}
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return <div className="mt-8 max-w-xl space-y-4">{children}</div>
}

/**
 * Non-list states shared by both pages: load errors (including "matching
 * unavailable" for this hackathon) and a profile that isn't confirmed yet.
 * Returns null for a ready response, which the page renders itself.
 */
export function MatchesStatePanel({
  slug,
  error,
  data,
  onRetry,
}: {
  slug: string | undefined
  error: string | null
  data: MatchesResponse | null
  onRetry: () => void
}) {
  if (error !== null) {
    return (
      <Shell>
        <FormAlert>{error}</FormAlert>
        <div className="flex flex-wrap gap-3">
          {slug && (
            <ButtonRouteLink to={`/hackathons/${slug}`} variant="outline" size="sm">
              Back to the hackathon
            </ButtonRouteLink>
          )}
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      </Shell>
    )
  }
  if (data?.state === 'profile_required') {
    const missing = data.profileStatus === 'missing'
    return (
      <Shell>
        <FormAlert tone="info">
          {missing
            ? 'Complete your interview and confirm your profile to see teammate recommendations for this hackathon.'
            : 'Confirm your profile to see teammate recommendations for this hackathon.'}
        </FormAlert>
        <div>
          <ButtonRouteLink
            to={`/hackathons/${data.hackathon.slug}/${missing ? 'interview' : 'profile'}`}
            variant="primary"
            size="sm"
          >
            {missing ? 'Go to your interview' : 'Review your profile'}
          </ButtonRouteLink>
        </div>
      </Shell>
    )
  }
  return null
}
