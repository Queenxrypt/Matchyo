import { describe, expect, it } from 'vitest'
import {
  cleanPrizes,
  formToHackathonInsert,
  formatDateRange,
  formatDateTime,
  formatUtcOffset,
  hackathonToForm,
  isValidTimeZone,
  joinabilityOf,
  parseList,
  timeZoneDisplayName,
  timeZoneOptionLabel,
  toSlug,
  utcToZonedWall,
  validateHackathonForm,
  zoneOffsetMinutes,
  zonedToUtc,
  EMPTY_HACKATHON_FORM,
  type HackathonFormValues,
} from './logic'
import type { Hackathon } from './types'

const NOW = new Date('2026-12-18T12:00:00Z')

const joinableSource = {
  status: 'published' as const,
  membership_closed: false,
  registration_deadline: null,
  ends_at: '2026-12-21T07:59:00Z',
}

describe('joinabilityOf', () => {
  it('is open for a published, unended hackathon', () => {
    expect(joinabilityOf(joinableSource, NOW)).toBe('open')
  })

  it('follows each blocking rule in turn', () => {
    expect(joinabilityOf({ ...joinableSource, status: 'draft' }, NOW)).toBe('unpublished')
    expect(joinabilityOf({ ...joinableSource, membership_closed: true }, NOW)).toBe('closed')
    expect(
      joinabilityOf({ ...joinableSource, registration_deadline: '2026-12-15T00:00:00Z' }, NOW),
    ).toBe('registration_ended')
    expect(joinabilityOf({ ...joinableSource, ends_at: '2026-12-16T00:00:00Z' }, NOW)).toBe('ended')
  })

  it('stays open without deadlines or end date', () => {
    expect(
      joinabilityOf({ ...joinableSource, registration_deadline: null, ends_at: null }, NOW),
    ).toBe('open')
  })

  it('treats a future registration deadline as still open', () => {
    expect(
      joinabilityOf({ ...joinableSource, registration_deadline: '2026-12-20T00:00:00Z' }, NOW),
    ).toBe('open')
  })
})

describe('time zones', () => {
  it('converts 08:59 wall time in Africa/Lagos to 07:59 UTC', () => {
    expect(zonedToUtc('2026-12-21T08:59', 'Africa/Lagos').toISOString()).toBe(
      '2026-12-21T07:59:00.000Z',
    )
  })

  it('converts back from UTC to wall time', () => {
    expect(utcToZonedWall('2026-12-21T07:59:00Z', 'Africa/Lagos')).toBe('2026-12-21T08:59')
  })

  it('round-trips a wall time through both conversions', () => {
    const utc = zonedToUtc('2027-03-05T14:30', 'America/New_York')
    expect(utcToZonedWall(utc.toISOString(), 'America/New_York')).toBe('2027-03-05T14:30')
  })

  it('labels Africa/Lagos as WAT and shows offsets otherwise', () => {
    expect(formatDateTime('2026-12-21T07:59:00Z', 'Africa/Lagos')).toContain('WAT')
    expect(formatDateTime('2026-12-21T07:59:00Z', 'Europe/London')).toMatch(/GMT/)
  })

  it('formats the Fireworks deadline as 08:59 WAT', () => {
    const text = formatDateTime('2026-12-21T07:59:00Z', 'Africa/Lagos')
    expect(text).toContain('08:59')
    expect(text).toContain('WAT')
  })

  it('validates IANA zone names', () => {
    expect(isValidTimeZone('Africa/Lagos')).toBe(true)
    expect(isValidTimeZone('Not/AZone')).toBe(false)
    expect(isValidTimeZone('')).toBe(false)
  })
})

describe('time zone display names and offsets', () => {
  it('derives human-readable names from IANA identifiers', () => {
    expect(timeZoneDisplayName('Africa/Lagos')).toBe('Lagos')
    expect(timeZoneDisplayName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
    expect(timeZoneDisplayName('UTC')).toBe('UTC')
    expect(timeZoneDisplayName('Etc/GMT+5')).toBe('Etc/GMT+5')
  })

  it('formats compact offsets', () => {
    expect(formatUtcOffset(0)).toBe('UTC')
    expect(formatUtcOffset(60)).toBe('UTC+1')
    expect(formatUtcOffset(-300)).toBe('UTC-5')
    expect(formatUtcOffset(330)).toBe('UTC+5:30')
    expect(formatUtcOffset(345)).toBe('UTC+5:45')
  })

  it('follows DST rules at the reference date', () => {
    expect(zoneOffsetMinutes('Europe/London', new Date('2027-01-15T12:00:00Z'))).toBe(0)
    expect(zoneOffsetMinutes('Europe/London', new Date('2027-07-15T12:00:00Z'))).toBe(60)
    expect(zoneOffsetMinutes('America/New_York', new Date('2027-01-15T12:00:00Z'))).toBe(-300)
    expect(zoneOffsetMinutes('America/New_York', new Date('2027-07-15T12:00:00Z'))).toBe(-240)
    expect(zoneOffsetMinutes('Africa/Lagos', new Date('2027-07-15T12:00:00Z'))).toBe(60)
  })

  it('labels options with name and offset', () => {
    expect(timeZoneOptionLabel('Africa/Lagos', new Date('2027-01-15T12:00:00Z'))).toBe('Lagos (UTC+1)')
    expect(timeZoneOptionLabel('Europe/London', new Date('2027-07-15T12:00:00Z'))).toBe('London (UTC+1)')
    expect(timeZoneOptionLabel('UTC', new Date('2027-01-15T12:00:00Z'))).toBe('UTC (UTC+0)')
  })

  it('returns whole-minute offsets even when the reference instant has sub-second precision', () => {
    // Regression: milliseconds used to leak into the offset (UTC+0:59.99…).
    expect(zoneOffsetMinutes('Africa/Lagos', new Date('2027-01-15T12:00:00.999Z'))).toBe(60)
    expect(zoneOffsetMinutes('America/New_York', new Date('2027-07-04T12:00:00.500Z'))).toBe(-240)
    expect(zoneOffsetMinutes('Africa/Abidjan', new Date('2027-01-15T12:00:00.123Z'))).toBe(0)
  })

  it('labels offsets as whole minutes regardless of sub-second reference time', () => {
    expect(timeZoneOptionLabel('Africa/Lagos', new Date('2027-01-15T12:00:00.123Z'))).toBe('Lagos (UTC+1)')
    expect(timeZoneOptionLabel('Africa/Abidjan', new Date('2027-01-15T12:00:00.999Z'))).toBe('Abidjan (UTC)')
    expect(formatUtcOffset(59.9915664)).toBe('UTC+1')
  })
})

describe('formatDateRange', () => {
  it('renders same-month ranges compactly in the event zone', () => {
    expect(
      formatDateRange('2026-12-14T00:00:00Z', '2026-12-21T07:59:00Z', 'Africa/Lagos'),
    ).toBe('14–21 Dec 2026')
  })

  it('handles cross-month and cross-year ranges', () => {
    expect(formatDateRange('2026-11-28T00:00:00Z', '2026-12-03T00:00:00Z', 'UTC')).toBe(
      '28 Nov – 3 Dec 2026',
    )
    expect(formatDateRange('2026-12-28T00:00:00Z', '2027-01-04T00:00:00Z', 'UTC')).toBe(
      '28 Dec 2026 – 4 Jan 2027',
    )
  })

  it('returns null when no dates are set', () => {
    expect(formatDateRange(null, null)).toBeNull()
    expect(formatDateRange('2026-12-14T00:00:00Z', null, 'UTC')).toBe('14 Dec 2026')
  })
})

describe('slugs', () => {
  it('derives URL-safe slugs from names', () => {
    expect(toSlug('Fireworks Ultra-fast Buildathon!')).toBe('fireworks-ultra-fast-buildathon')
    expect(toSlug('  Café & Crème 2027 ')).toBe('cafe-creme-2027')
    expect(toSlug('???')).toBe('')
  })
})

describe('parseList and cleanPrizes', () => {
  it('splits and trims comma-separated lists', () => {
    expect(parseList('Indie, Startup , , AI')).toEqual(['Indie', 'Startup', 'AI'])
  })

  it('keeps only complete prize rows', () => {
    expect(
      cleanPrizes([
        { place: '1st', reward: 'USD 500' },
        { place: '', reward: '' },
        { place: '2nd', reward: '' },
      ]),
    ).toEqual([{ place: '1st', reward: 'USD 500' }])
  })
})

const validForm: HackathonFormValues = {
  ...EMPTY_HACKATHON_FORM,
  name: 'Test Hackathon',
  slug: 'test-hackathon',
  description: 'A hackathon for tests.',
  organiser: 'Test Org',
  officialUrl: 'https://example.com/athon',
  timezone: 'Africa/Lagos',
  startsAt: '2027-01-10T09:00',
  endsAt: '2027-01-17T18:00',
  submissionDeadline: '2027-01-17T18:00',
  tracks: 'Indie, Startup',
  requiredTechnologies: 'Fireworks Nexus',
}

describe('validateHackathonForm', () => {
  it('passes a valid form', () => {
    expect(validateHackathonForm(validForm)).toEqual({})
  })

  it('requires the essentials', () => {
    const errors = validateHackathonForm(EMPTY_HACKATHON_FORM)
    expect(errors.name).toBeDefined()
    expect(errors.slug).toBeDefined()
    expect(errors.description).toBeDefined()
    expect(errors.organiser).toBeDefined()
    expect(errors.officialUrl).toBe('Enter the official page link.')
  })

  it('rejects malformed slugs and non-https links', () => {
    expect(validateHackathonForm({ ...validForm, slug: 'Not A Slug' }).slug).toBeDefined()
    expect(validateHackathonForm({ ...validForm, officialUrl: 'http://example.com' }).officialUrl).toMatch(/https/)
  })

  it('enforces date ordering', () => {
    const errors = validateHackathonForm({ ...validForm, endsAt: '2027-01-09T09:00' })
    expect(errors.endsAt).toMatch(/after the start/)
  })

  it('rejects deadlines after the event ends', () => {
    const errors = validateHackathonForm({ ...validForm, submissionDeadline: '2027-01-18T10:00' })
    expect(errors.submissionDeadline).toMatch(/after the event/)
  })

  it('allows blank optional dates', () => {
    const errors = validateHackathonForm({
      ...validForm,
      startsAt: '',
      endsAt: '',
      submissionDeadline: '',
    })
    expect(errors.startsAt).toBeUndefined()
    expect(errors.endsAt).toBeUndefined()
    expect(errors.submissionDeadline).toBeUndefined()
  })

  it('requires complete prize rows', () => {
    expect(
      validateHackathonForm({ ...validForm, prizes: [{ place: '1st', reward: '' }] }).prizes,
    ).toMatch(/both/)
  })
})

describe('form conversion', () => {
  it('preselects Africa/Lagos for new listings', () => {
    expect(EMPTY_HACKATHON_FORM.timezone).toBe('Africa/Lagos')
  })

  it('converts event times in UTC when the standalone UTC zone is selected', () => {
    const insert = formToHackathonInsert({ ...validForm, timezone: 'UTC' })
    expect(insert.timezone).toBe('UTC')
    expect(insert.starts_at).toBe('2027-01-10T09:00:00.000Z') // 09:00 wall time, no shift
    expect(insert.ends_at).toBe('2027-01-17T18:00:00.000Z') // 18:00 wall time, no shift
    expect(insert.submission_deadline).toBe('2027-01-17T18:00:00.000Z')
  })

  it('converts form values to a database insert in the event zone', () => {
    const insert = formToHackathonInsert(validForm)
    expect(insert.starts_at).toBe('2027-01-10T08:00:00.000Z') // 09:00 WAT
    expect(insert.ends_at).toBe('2027-01-17T17:00:00.000Z') // 18:00 WAT
    expect(insert.tracks).toEqual(['Indie', 'Startup'])
    expect(insert.required_technologies).toEqual(['Fireworks Nexus'])
    expect(insert.prizes).toBeNull()
    expect(insert.eligibility).toBeNull()
  })

  it('round-trips a hackathon row through the form', () => {
    const hackathon: Hackathon = {
      id: 'h1',
      slug: 'test-hackathon',
      name: 'Test Hackathon',
      description: 'A hackathon for tests.',
      organiser: 'Test Org',
      starts_at: '2027-01-10T08:00:00Z',
      ends_at: '2027-01-17T17:00:00Z',
      registration_deadline: null,
      submission_deadline: '2027-01-17T17:00:00Z',
      prize_pool: 'Up to USD 10,000',
      prizes: [{ place: '1st', reward: 'USD 5,000' }],
      tracks: ['Indie'],
      required_technologies: ['Fireworks Nexus'],
      eligibility: 'Open to all.',
      official_url: 'https://example.com/athon',
      timezone: 'Africa/Lagos',
      status: 'published',
      membership_closed: false,
      created_by: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    }
    const form = hackathonToForm(hackathon)
    expect(form.startsAt).toBe('2027-01-10T09:00')
    expect(form.submissionDeadline).toBe('2027-01-17T18:00')
    expect(form.tracks).toBe('Indie')
    expect(form.prizes).toEqual([{ place: '1st', reward: 'USD 5,000' }])

    const insert = formToHackathonInsert(form)
    expect(new Date(insert.starts_at!).getTime()).toBe(new Date(hackathon.starts_at!).getTime())
    expect(new Date(insert.ends_at!).getTime()).toBe(new Date(hackathon.ends_at!).getTime())
    expect(insert.prizes).toEqual(hackathon.prizes)
  })
})
