import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Hackathon } from '../hackathons/types'
import { HackathonCard } from './HackathonCard'

const base: Hackathon = {
  id: 'h1',
  slug: 'test-hackathon',
  name: 'Test Hackathon',
  description: 'A hackathon for tests.',
  organiser: 'Test Org',
  starts_at: '2027-01-10T00:00:00Z',
  ends_at: '2027-01-17T23:59:59Z',
  registration_deadline: null,
  submission_deadline: '2027-01-17T23:59:59Z',
  prize_pool: 'Up to USD 10,000',
  prizes: null,
  tracks: ['Indie', 'Startup'],
  required_technologies: ['Fireworks Nexus'],
  eligibility: null,
  official_url: 'https://example.com/athon',
  timezone: 'Africa/Lagos',
  status: 'published',
  membership_closed: false,
  created_by: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

function renderCard(props: Partial<Parameters<typeof HackathonCard>[0]> = {}) {
  return render(
    <MemoryRouter>
      <HackathonCard hackathon={props.hackathon ?? base} {...props} />
    </MemoryRouter>,
  )
}

describe('HackathonCard', () => {
  it('shows name, organiser, dates, tracks and prize summary, and links to details', () => {
    renderCard()
    const link = screen.getByRole('link', { name: /test hackathon/i })
    expect(link.getAttribute('href')).toBe('/hackathons/test-hackathon')
    expect(screen.getByText('Test Org')).toBeTruthy()
    // Dates are shown in the event zone: 17 Jan 23:59 UTC is already 18 Jan in Lagos.
    expect(screen.getByText('10–18 Jan 2027')).toBeTruthy()
    expect(screen.getByText('Indie')).toBeTruthy()
    expect(screen.getByText('Startup')).toBeTruthy()
    expect(screen.getByText('Fireworks Nexus')).toBeTruthy()
    expect(screen.getByText('Up to USD 10,000')).toBeTruthy()
  })

  it('shows the submission deadline in the event zone', () => {
    renderCard()
    const line = screen.getByText(/Submit by/).closest('p')
    expect(line?.textContent).toContain('WAT')
  })

  it('hides the prize and deadline when they are not set', () => {
    renderCard({
      hackathon: { ...base, prize_pool: null, submission_deadline: null, starts_at: null, ends_at: null },
    })
    expect(screen.queryByText('Up to USD 10,000')).toBeNull()
    expect(screen.queryByText(/Submit by/)).toBeNull()
    expect(screen.queryByText(/2027/)).toBeNull()
  })

  it('marks joined hackathons and closed registration', () => {
    const { rerender } = renderCard({ joined: true })
    expect(screen.getByText('Joined')).toBeTruthy()

    rerender(
      <MemoryRouter>
        <HackathonCard
          hackathon={{ ...base, registration_deadline: '2026-12-01T00:00:00Z' }}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('Registration closed')).toBeTruthy()
  })
})
