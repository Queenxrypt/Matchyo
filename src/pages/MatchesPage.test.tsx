import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { rankMatches } from '../../server/matching/scoring'
import type { MatchCandidate, MatchesResponse, MatchingFields } from '../matching/types'
import { MatchesPage } from './MatchesPage'

vi.mock('../matching/api', () => ({ loadMatches: vi.fn() }))
import { loadMatches } from '../matching/api'

const mockLoad = vi.mocked(loadMatches)

const viewer: MatchingFields = {
  skills: ['React', 'TypeScript'],
  projectInterests: ['Fintech'],
  experienceSummary: 'Built React dashboards.',
  preferredRoles: ['Frontend development'],
  hackathonGoal: 'Build a payments dashboard.',
  teammatePreferences: 'A backend developer.',
}

const candidate = (profileId: string, displayName: string | null, fields: Partial<MatchingFields>): MatchCandidate => ({
  profileId,
  displayName,
  skills: [],
  projectInterests: [],
  experienceSummary: '',
  preferredRoles: [],
  hackathonGoal: '',
  teammatePreferences: '',
  ...fields,
})

const strong = candidate('11111111-aaaa-0000-0000-000000000000', 'Ada', {
  skills: ['Python', 'PostgreSQL', 'Node.js'],
  projectInterests: ['Fintech'],
  experienceSummary: 'Built payment APIs.',
  preferredRoles: ['Backend development'],
  hackathonGoal: 'A payments dashboard API.',
  teammatePreferences: 'A frontend developer.',
})
const weak = candidate('22222222-bbbb-0000-0000-000000000000', null, {
  skills: ['React'],
  preferredRoles: ['Frontend development'],
})

const hackathon = { slug: 'alpha-athon', name: 'Alpha Athon' }
const ready = (candidates: MatchCandidate[]): MatchesResponse => ({
  state: 'ready',
  hackathon,
  matches: rankMatches(viewer, 'me', candidates),
})

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/hackathons/alpha-athon/matches']}>
      <Routes>
        <Route path="/hackathons/:slug/matches" element={<MatchesPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockLoad.mockReset()
})

describe('MatchesPage', () => {
  it('loads matches for the hackathon in the URL', async () => {
    mockLoad.mockResolvedValue({ ok: true, data: ready([strong, weak]) })
    renderPage()
    await screen.findByText('Ada')
    expect(mockLoad).toHaveBeenCalledWith('alpha-athon')
    expect(screen.getByText('Alpha Athon')).toBeTruthy()
  })

  it('shows each recommendation with name, score, roles, skills, interests and reasons, strongest first', async () => {
    const data = ready([weak, strong])
    mockLoad.mockResolvedValue({ ok: true, data })
    renderPage()
    const list = await screen.findByRole('list', { name: 'Recommended teammates' })
    const cards = within(list).getAllByRole('listitem', { name: undefined }).filter((li) => li.parentElement === list)
    expect(cards).toHaveLength(2)

    const [first, second] = data.state === 'ready' ? data.matches : []
    // Strongest first, clearly marked.
    expect(within(cards[0]).getByText('Ada')).toBeTruthy()
    expect(within(cards[0]).getByText('Top match')).toBeTruthy()
    expect(within(cards[1]).queryByText('Top match')).toBeNull()
    const tierLabel = { strong: 'strong match', good: 'good match', possible: 'possible match' }[first.tier]
    expect(
      within(cards[0]).getByRole('img', { name: `Compatibility score ${first.score} out of 100, ${tierLabel}` }),
    ).toBeTruthy()
    expect(first.score).toBeGreaterThan(second.score)

    // Card content comes from the actual profile.
    expect(within(cards[0]).getByRole('list', { name: 'Preferred roles' }).textContent).toContain('Backend development')
    expect(within(cards[0]).getByRole('list', { name: 'Relevant skills' }).textContent).toContain('PostgreSQL')
    expect(within(cards[0]).getByRole('list', { name: 'Project interests' }).textContent).toContain('Fintech')
    for (const reason of first.reasons) expect(within(cards[0]).getByText(reason)).toBeTruthy()

    // A participant without a display name gets a neutral label, never an email.
    expect(within(cards[1]).getByText('Participant 2222')).toBeTruthy()
    expect(within(cards[1]).getByText('Not provided')).toBeTruthy() // no interests listed

    const view = within(cards[0]).getByRole('link', { name: 'View Ada’s matching profile' })
    expect(view.getAttribute('href')).toBe(`/hackathons/alpha-athon/matches/${strong.profileId}`)
  })

  it('explains when no other participant has confirmed a profile yet', async () => {
    mockLoad.mockResolvedValue({ ok: true, data: ready([]) })
    renderPage()
    expect(await screen.findByText(/No other participants in this hackathon have confirmed/)).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Recommended teammates' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Back to the hackathon' }).getAttribute('href')).toBe('/hackathons/alpha-athon')
  })

  it('uses singular wording when exactly one other participant is eligible', async () => {
    mockLoad.mockResolvedValue({ ok: true, data: ready([strong]) })
    renderPage()
    expect(
      await screen.findByText(
        'There’s 1 other participant with a confirmed profile in this hackathon so far. More teammates will appear here as more people complete their profiles.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('Ada')).toBeTruthy()
  })

  it('uses plural wording with the actual count when two other participants are eligible', async () => {
    mockLoad.mockResolvedValue({ ok: true, data: ready([strong, weak]) })
    renderPage()
    expect(
      await screen.findByText(
        'There are 2 other participants with confirmed profiles in this hackathon so far. More teammates will appear here as more people complete their profiles.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/There’s 1 other participant/)).toBeNull()
  })

  it('shows no low-participant message once there are enough recommendations', async () => {
    const third = candidate('33333333-cccc-0000-0000-000000000000', 'Grace', { skills: ['Go'] })
    mockLoad.mockResolvedValue({ ok: true, data: ready([strong, weak, third]) })
    renderPage()
    await screen.findByText('Grace')
    expect(screen.queryByText(/with a confirmed profile in this hackathon so far/)).toBeNull()
    expect(screen.queryByText(/with confirmed profiles in this hackathon so far/)).toBeNull()
  })

  it('shows the empty state, not the low-participant message, when nobody else is eligible', async () => {
    mockLoad.mockResolvedValue({ ok: true, data: ready([]) })
    renderPage()
    await screen.findByText(/No other participants in this hackathon have confirmed/)
    expect(screen.queryByText(/in this hackathon so far/)).toBeNull()
  })

  it('asks for a confirmed profile before showing matches', async () => {
    mockLoad.mockResolvedValue({ ok: true, data: { state: 'profile_required', hackathon, profileStatus: 'draft' } })
    renderPage()
    expect(await screen.findByText(/Confirm your profile to see teammate recommendations/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Review your profile' }).getAttribute('href')).toBe('/hackathons/alpha-athon/profile')
  })

  it('sends a participant without a profile to the interview', async () => {
    mockLoad.mockResolvedValue({ ok: true, data: { state: 'profile_required', hackathon, profileStatus: 'missing' } })
    renderPage()
    expect(await screen.findByRole('link', { name: 'Go to your interview' })).toBeTruthy()
  })

  it('shows "matching unavailable" with a way back and a working retry', async () => {
    mockLoad.mockResolvedValueOnce({ ok: false, status: 404, message: 'Matching isn’t available for this hackathon.' })
    mockLoad.mockResolvedValueOnce({ ok: true, data: ready([strong]) })
    renderPage()
    expect(await screen.findByText('Matching isn’t available for this hackathon.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Back to the hackathon' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Ada')).toBeTruthy()
    expect(mockLoad).toHaveBeenCalledTimes(2)
  })

  it('never shows placeholder participants when loading fails unexpectedly', async () => {
    mockLoad.mockRejectedValue(new TypeError('network'))
    renderPage()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Recommended teammates' })).toBeNull()
  })

  describe('responsive layout', () => {
    // jsdom has no layout engine, so these tests check the responsive markup
    // (one column on mobile, two from the lg breakpoint) and that all content
    // renders at phone and desktop widths. Visual layout is checked in a browser.
    it.each([
      ['mobile', 375],
      ['desktop', 1280],
    ])('renders every recommendation on %s (%ipx)', async (_label, width) => {
      window.innerWidth = width
      window.dispatchEvent(new Event('resize'))
      mockLoad.mockResolvedValue({ ok: true, data: ready([strong, weak]) })
      renderPage()
      const list = await screen.findByRole('list', { name: 'Recommended teammates' })
      expect(list.className).toContain('grid-cols-1')
      expect(list.className).toContain('lg:grid-cols-2')
      await waitFor(() => expect(screen.getAllByRole('link', { name: /matching profile/ })).toHaveLength(2))
      // Long names wrap instead of overflowing narrow cards.
      expect(screen.getByRole('heading', { name: 'Ada' }).className).toContain('break-words')
    })
  })
})
