import { Link } from 'react-router-dom'
import { formatDateRange, formatDateTime, joinabilityOf } from '../hackathons/logic'
import type { Hackathon } from '../hackathons/types'

type Tone = 'accent' | 'muted'

function Badge({ tone, children }: { tone: Tone; children: string }) {
  const styles: Record<Tone, string> = {
    accent: 'border-orange/60 bg-orange/15 text-orange',
    muted: 'border-warm-white/15 bg-warm-white/5 text-grey',
  }
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[tone]}`}
    >
      {children}
    </span>
  )
}

function Chip({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-burgundy/80 bg-burgundy/20 px-2.5 py-0.5 text-xs text-warm-white/80">
      {children}
    </span>
  )
}

type HackathonCardProps = {
  hackathon: Hackathon
  /** Shown when the viewer has joined (used on discovery and My Hackathons). */
  joined?: boolean
  className?: string
}

/** A hackathon listing card linking to the details page. */
export function HackathonCard({ hackathon, joined = false, className = '' }: HackathonCardProps) {
  const zone = hackathon.timezone ?? undefined
  const dates = formatDateRange(hackathon.starts_at, hackathon.ends_at, zone)
  const joinability = joinabilityOf(hackathon)

  return (
    <Link
      to={`/hackathons/${hackathon.slug}`}
      className={`group flex flex-col gap-4 rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 transition-[border-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-orange/60 hover:shadow-[0_18px_40px_-24px_rgb(255_109_41/0.55)] active:translate-y-0 active:border-orange/80 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-widest text-grey uppercase">{hackathon.organiser}</p>
          <h3 className="mt-2 text-xl leading-snug font-semibold text-warm-white transition-colors duration-200 group-hover:text-orange motion-reduce:transition-none">
            {hackathon.name}
          </h3>
        </div>
        {joined && <Badge tone="accent">Joined</Badge>}
      </div>

      {dates && <p className="text-sm text-warm-white/85">{dates}</p>}

      {hackathon.submission_deadline && (
        <p className="text-sm text-warm-white/70">
          <span className="text-grey">Submit by</span> {formatDateTime(hackathon.submission_deadline, zone)}
        </p>
      )}

      {(hackathon.tracks.length > 0 || hackathon.required_technologies.length > 0) && (
        <ul className="flex flex-wrap gap-2" aria-label="Tracks and requirements">
          {hackathon.tracks.map((track) => (
            <li key={track}>
              <Chip>{track}</Chip>
            </li>
          ))}
          {hackathon.required_technologies.map((tech) => (
            <li key={tech}>
              <Chip>{tech}</Chip>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
        {hackathon.prize_pool && (
          <span className="text-sm font-medium text-orange">{hackathon.prize_pool}</span>
        )}
        {!joined && joinability === 'registration_ended' && <Badge tone="muted">Registration closed</Badge>}
        {!joined && joinability === 'ended' && <Badge tone="muted">Ended</Badge>}
        {!joined && joinability === 'closed' && <Badge tone="muted">Closed</Badge>}
      </div>
    </Link>
  )
}
