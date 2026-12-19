import type { Hackathon, HackathonInsert, Prize } from './types'

/**
 * Pure hackathon logic: joinability, time zones, slugs and admin-form handling.
 * No Supabase access here, so everything is unit-testable without a network.
 */

/* ------------------------------------------------------------------ joinable */

export type Joinability = 'open' | 'unpublished' | 'closed' | 'registration_ended' | 'ended'

type JoinabilitySource = Pick<
  Hackathon,
  'status' | 'membership_closed' | 'registration_deadline' | 'ends_at'
>

/** Mirrors the database's is_hackathon_joinable() rule (migration 0002). */
export function joinabilityOf(hackathon: JoinabilitySource, now: Date = new Date()): Joinability {
  if (hackathon.status !== 'published') return 'unpublished'
  if (hackathon.membership_closed) return 'closed'
  const deadline = hackathon.registration_deadline
  if (deadline && new Date(deadline).getTime() <= now.getTime()) return 'registration_ended'
  const end = hackathon.ends_at
  if (end && new Date(end).getTime() <= now.getTime()) return 'ended'
  return 'open'
}

export const JOINABILITY_MESSAGE: Record<Exclude<Joinability, 'open'>, string> = {
  unpublished: 'This hackathon isn’t available yet.',
  closed: 'Membership for this hackathon is closed.',
  registration_ended: 'Registration for this hackathon has closed.',
  ended: 'This hackathon has ended.',
}

/* ------------------------------------------------------------------ time */

export const DEFAULT_EVENT_TIMEZONE = 'UTC'

/** Time zone preselected for new listings in the admin form. */
export const DEFAULT_LISTING_TIMEZONE = 'Africa/Lagos'

/** The viewer's own IANA time zone. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_EVENT_TIMEZONE
  } catch {
    return DEFAULT_EVENT_TIMEZONE
  }
}

/** Zones whose civil abbreviation (like WAT) matters to Matchyo's listings. */
const ZONE_LABELS: Record<string, string> = {
  'Africa/Lagos': 'WAT',
}

/**
 * Short label for a time zone: a known civil abbreviation when we have one,
 * otherwise what Intl gives us (usually "GMT+1"), otherwise the zone name.
 */
export function timeZoneLabel(timeZone: string): string {
  const known = ZONE_LABELS[timeZone]
  if (known) return known
  try {
    const part = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'short' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName')
    return part?.value ?? timeZone
  } catch {
    return timeZone
  }
}

function zoneFormatter(options: Intl.DateTimeFormatOptions, timeZone?: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(
    'en-GB',
    timeZone ? { ...options, timeZone } : { ...options, timeZone: localTimeZone() },
  )
}

/** "21 Dec 2026, 08:59 WAT" (or in the event zone when given). */
export function formatDateTime(iso: string, timeZone?: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const text = zoneFormatter(
    { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    timeZone,
  ).format(date)
  return `${text} ${timeZoneLabel(timeZone ?? localTimeZone())}`
}

/** "21 Dec 2026" (or in the event zone when given). */
export function formatDate(iso: string, timeZone?: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return zoneFormatter({ day: 'numeric', month: 'short', year: 'numeric' }, timeZone).format(date)
}

/** "14–21 Dec 2026", "14 Dec 2026 – 3 Jan 2027" or null when no dates are set. */
export function formatDateRange(startIso: string | null, endIso: string | null, timeZone?: string): string | null {
  if (!startIso && !endIso) return null
  if (!endIso) return formatDate(startIso!, timeZone)
  if (!startIso) return formatDate(endIso, timeZone)

  const parts = (iso: string) => {
    const date = new Date(iso)
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      zoneFormatter({ day: 'numeric', month: 'short', year: 'numeric' }, timeZone)
        .formatToParts(date)
        .find((p) => p.type === type)?.value ?? ''
    return { day: get('day'), month: get('month'), year: get('year') }
  }
  const start = parts(startIso)
  const end = parts(endIso)

  if (start.year === end.year && start.month === end.month)
    return `${start.day}–${end.day} ${end.month} ${end.year}`
  if (start.year === end.year) return `${start.day} ${start.month} – ${end.day} ${end.month} ${end.year}`
  return `${start.day} ${start.month} ${start.year} – ${end.day} ${end.month} ${end.year}`
}

function partsInZone(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return {
    asUtc: Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')),
  }
}

function zoneOffsetMs(timeZone: string, at: Date): number {
  // Formatted parts carry only whole seconds, so a reference instant with
  // sub-second precision would leak milliseconds into the offset (e.g.
  // "UTC+0:59.99"). Compare at whole seconds; real zone offsets, including
  // daylight-saving changes, only shift at whole-minute boundaries.
  const atSeconds = new Date(Math.floor(at.getTime() / 1000) * 1000)
  return partsInZone(atSeconds, timeZone).asUtc - atSeconds.getTime()
}

/** The offset in minutes a zone is ahead of UTC at the given instant (for labels/tests). */
export function zoneOffsetMinutes(timeZone: string, at: Date = new Date()): number {
  // Always whole minutes: modern offsets are whole minutes, and rounding keeps
  // rare historical sub-minute offsets from producing fractional labels.
  return Math.round(zoneOffsetMs(timeZone, at) / 60_000)
}

/** Human-readable name for an IANA identifier: "Lagos", "New York", "Buenos Aires". */
export function timeZoneDisplayName(timeZone: string): string {
  if (!timeZone.includes('/')) return timeZone.replace(/_/g, ' ')
  const last = timeZone.split('/').pop() ?? timeZone
  // Etc/GMT-style zones read better whole: "Etc/GMT+5".
  if (last.startsWith('GMT')) return timeZone.replace(/_/g, ' ')
  return last.replace(/_/g, ' ')
}

/** Compact UTC offset label: "UTC", "UTC+1", "UTC+5:30", "UTC-8". */
export function formatUtcOffset(minutes: number): string {
  if (minutes === 0) return 'UTC'
  const sign = minutes < 0 ? '-' : '+'
  // Offsets are whole minutes; rounding guards the formatting boundary.
  const total = Math.abs(Math.round(minutes))
  const hours = Math.floor(total / 60)
  const remainder = total % 60
  return `UTC${sign}${hours}${remainder ? `:${String(remainder).padStart(2, '0')}` : ''}`
}

/** Dropdown label for a zone at a reference instant, e.g. "Lagos (UTC+1)". */
export function timeZoneOptionLabel(timeZone: string, at: Date = new Date()): string {
  // The standalone UTC option reads "UTC (UTC+0)" so its zero offset is explicit.
  if (timeZone === 'UTC') return 'UTC (UTC+0)'
  const name = timeZoneDisplayName(timeZone)
  try {
    const offset = formatUtcOffset(zoneOffsetMinutes(timeZone, at))
    return `${name} (${offset})`
  } catch {
    return name
  }
}

/**
 * Converts wall-clock time in a zone ("2026-12-21T08:59" in Africa/Lagos) to a
 * Date, without a date library. Two passes handle DST boundaries.
 */
export function zonedToUtc(wall: string, timeZone: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(wall)
  if (!match) return new Date(NaN)
  const [, y, mo, d, hh, mm] = match
  const naive = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm))
  let ts = naive
  for (let pass = 0; pass < 2; pass++) {
    ts = naive - zoneOffsetMs(timeZone, new Date(ts))
  }
  return new Date(ts)
}

/** The inverse of zonedToUtc: an instant rendered as wall-clock input value. */
export function utcToZonedWall(iso: string, timeZone: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone })
    return true
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ slugs */

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const SLUG_MAX_LENGTH = 80

export function toSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, '')
}

/* ------------------------------------------------------------------ admin form */

export type PrizeDraft = { place: string; reward: string }

export type HackathonFormValues = {
  name: string
  slug: string
  description: string
  organiser: string
  officialUrl: string
  timezone: string
  /** Wall-clock values from datetime-local inputs, in the event time zone. Empty = not set. */
  startsAt: string
  endsAt: string
  registrationDeadline: string
  submissionDeadline: string
  prizePool: string
  eligibility: string
  /** Comma-separated lists. */
  tracks: string
  requiredTechnologies: string
  prizes: PrizeDraft[]
  membershipClosed: boolean
}

export const EMPTY_HACKATHON_FORM: HackathonFormValues = {
  name: '',
  slug: '',
  description: '',
  organiser: '',
  officialUrl: '',
  timezone: DEFAULT_LISTING_TIMEZONE,
  startsAt: '',
  endsAt: '',
  registrationDeadline: '',
  submissionDeadline: '',
  prizePool: '',
  eligibility: '',
  tracks: '',
  requiredTechnologies: '',
  prizes: [],
  membershipClosed: false,
}

export type HackathonFormErrors = Partial<
  Record<
    | 'name'
    | 'slug'
    | 'description'
    | 'organiser'
    | 'officialUrl'
    | 'timezone'
    | 'startsAt'
    | 'endsAt'
    | 'registrationDeadline'
    | 'submissionDeadline'
    | 'prizePool'
    | 'eligibility'
    | 'tracks'
    | 'requiredTechnologies'
    | 'prizes',
    string
  >
>

export function parseList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function validHttpsUrl(raw: string): boolean {
  if (!/^https:\/\//.test(raw)) return false
  try {
    const url = new URL(raw)
    return url.hostname.includes('.')
  } catch {
    return false
  }
}

export function cleanPrizes(prizes: PrizeDraft[]): Prize[] {
  return prizes
    .map(({ place, reward }) => ({ place: place.trim(), reward: reward.trim() }))
    .filter((prize) => prize.place && prize.reward)
}

export function validateHackathonForm(values: HackathonFormValues): HackathonFormErrors {
  const errors: HackathonFormErrors = {}

  const name = values.name.trim()
  if (!name) errors.name = 'Enter a name.'
  else if (name.length > 120) errors.name = 'Keep the name under 120 characters.'

  const slug = values.slug.trim()
  if (!slug) errors.slug = 'Enter a URL slug.'
  else if (!SLUG_PATTERN.test(slug)) errors.slug = 'Use lowercase letters, numbers and single hyphens.'
  else if (slug.length > SLUG_MAX_LENGTH) errors.slug = `Keep the slug under ${SLUG_MAX_LENGTH} characters.`

  const description = values.description.trim()
  if (!description) errors.description = 'Enter a description.'
  else if (description.length > 5000) errors.description = 'Keep the description under 5000 characters.'

  const organiser = values.organiser.trim()
  if (!organiser) errors.organiser = 'Enter the organiser.'
  else if (organiser.length > 120) errors.organiser = 'Keep the organiser under 120 characters.'

  const officialUrl = values.officialUrl.trim()
  if (!officialUrl) errors.officialUrl = 'Enter the official page link.'
  else if (!validHttpsUrl(officialUrl)) errors.officialUrl = 'Enter a full https:// link.'
  else if (officialUrl.length > 2048) errors.officialUrl = 'That link is too long.'

  if (!isValidTimeZone(values.timezone)) errors.timezone = 'Choose a valid time zone.'

  const zone = values.timezone || DEFAULT_EVENT_TIMEZONE
  const start = values.startsAt ? zonedToUtc(values.startsAt, zone) : null
  const end = values.endsAt ? zonedToUtc(values.endsAt, zone) : null
  const registration = values.registrationDeadline ? zonedToUtc(values.registrationDeadline, zone) : null
  const submission = values.submissionDeadline ? zonedToUtc(values.submissionDeadline, zone) : null

  for (const [value, label, field] of [
    [start, 'start', 'startsAt'],
    [end, 'end', 'endsAt'],
    [registration, 'registration deadline', 'registrationDeadline'],
    [submission, 'submission deadline', 'submissionDeadline'],
  ] as const) {
    if (value && Number.isNaN(value.getTime())) {
      errors[field] = `Enter a valid ${label} date.`
    }
  }

  if (start && end && !Number.isNaN(end.getTime()) && end.getTime() <= start.getTime()) {
    errors.endsAt = 'The end must come after the start.'
  }
  if (registration && end && !Number.isNaN(end.getTime()) && registration.getTime() > end.getTime()) {
    errors.registrationDeadline = 'Registration can’t close after the event ends.'
  }
  if (submission && end && !Number.isNaN(end.getTime()) && submission.getTime() > end.getTime()) {
    errors.submissionDeadline = 'The submission deadline can’t be after the event ends.'
  }

  const prizePool = values.prizePool.trim()
  if (prizePool.length > 200) errors.prizePool = 'Keep the prize summary under 200 characters.'
  if (values.eligibility.trim().length > 2000) errors.eligibility = 'Keep eligibility under 2000 characters.'
  if (parseList(values.tracks).join(',').length > 1000) errors.tracks = 'Too many tracks.'
  if (parseList(values.requiredTechnologies).join(',').length > 1000)
    errors.requiredTechnologies = 'Too many technologies.'

  const filled = values.prizes.filter((p) => p.place.trim() || p.reward.trim())
  if (filled.some((p) => !p.place.trim() || !p.reward.trim())) {
    errors.prizes = 'Every prize needs both a place and a reward.'
  } else if (filled.length > 20) {
    errors.prizes = 'Keep it to 20 prizes or fewer.'
  }

  return errors
}

/** Converts validated form values to a database insert. */
export function formToHackathonInsert(values: HackathonFormValues): HackathonInsert {
  const zone = values.timezone || DEFAULT_EVENT_TIMEZONE
  return {
    name: values.name.trim(),
    slug: values.slug.trim(),
    description: values.description.trim(),
    organiser: values.organiser.trim(),
    official_url: values.officialUrl.trim(),
    timezone: values.timezone,
    starts_at: values.startsAt ? zonedToUtc(values.startsAt, zone).toISOString() : null,
    ends_at: values.endsAt ? zonedToUtc(values.endsAt, zone).toISOString() : null,
    registration_deadline: values.registrationDeadline
      ? zonedToUtc(values.registrationDeadline, zone).toISOString()
      : null,
    submission_deadline: values.submissionDeadline
      ? zonedToUtc(values.submissionDeadline, zone).toISOString()
      : null,
    prize_pool: values.prizePool.trim() || null,
    prizes: cleanPrizes(values.prizes).length > 0 ? cleanPrizes(values.prizes) : null,
    tracks: parseList(values.tracks),
    required_technologies: parseList(values.requiredTechnologies),
    eligibility: values.eligibility.trim() || null,
    membership_closed: values.membershipClosed,
  }
}

/** Converts a hackathon row back into editable form values. */
export function hackathonToForm(hackathon: Hackathon): HackathonFormValues {
  const zone = hackathon.timezone || DEFAULT_EVENT_TIMEZONE
  return {
    name: hackathon.name,
    slug: hackathon.slug,
    description: hackathon.description,
    organiser: hackathon.organiser,
    officialUrl: hackathon.official_url,
    timezone: zone,
    startsAt: hackathon.starts_at ? utcToZonedWall(hackathon.starts_at, zone) : '',
    endsAt: hackathon.ends_at ? utcToZonedWall(hackathon.ends_at, zone) : '',
    registrationDeadline: hackathon.registration_deadline
      ? utcToZonedWall(hackathon.registration_deadline, zone)
      : '',
    submissionDeadline: hackathon.submission_deadline
      ? utcToZonedWall(hackathon.submission_deadline, zone)
      : '',
    prizePool: hackathon.prize_pool ?? '',
    eligibility: hackathon.eligibility ?? '',
    tracks: hackathon.tracks.join(', '),
    requiredTechnologies: hackathon.required_technologies.join(', '),
    prizes: (hackathon.prizes ?? []).map((prize) => ({ ...prize })),
    membershipClosed: hackathon.membership_closed,
  }
}
