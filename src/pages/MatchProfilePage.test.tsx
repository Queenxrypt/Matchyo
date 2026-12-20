import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { rankMatches } from '../../server/matching/scoring'
import type { MatchCandidate, MatchesResponse } from '../matching/types'
import { MatchProfilePage } from './MatchProfilePage'

vi.mock('../matching/api', () => ({ loadMatches: vi.fn() }))
import { loadMatches } from '../matching/api'

const mockLoad = vi.mocked(loadMatches)

const ada: MatchCandidate = {
  profileId: '11111111-aaaa-0000-0000-000000000000',
  displayName: 'Ada',
  skills: ['Python', 'PostgreSQL'],
  projectInterests: ['Fintech'],
  experienceSummary: 'Built payment APIs.',
  preferredRoles: ['Backend development'],
  hackathonGoal: 'A payments API.',
  teammatePreferences: '',
}

const viewer = {
  skills: ['React'],
  projectInterests: ['Fintech'],
  experienceSummary: '',
  preferredRoles: ['Frontend development'],
  hackathonGoal: 'A payments dashboard.',
  teammatePreferences: '',
}

const data: MatchesResponse = {
  state: 'ready',
  hackathon: { slug: 'alpha-athon', name: 'Alpha Athon' },
  matches: rankMatches(viewer, 'me', [ada]),
}

function renderAt(profileId: string) {
  return render(
    <MemoryRouter initialEntries={[`/hackathons/alpha-athon/matches/${profileId}`]}>
      <Routes>
        <Route path="/hackathons/:slug/matches/:profileId" element={<MatchProfilePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => mockLoad.mockReset())

describe('MatchProfilePage', () => {
  it('shows the confirmed matching profile, overall score and reasons', async () => {
    mockLoad.mockResolvedValue({ ok: true, data })
    renderAt(ada.profileId)
    expect(await screen.findByRole('heading', { name: 'Ada', level: 1 })).toBeTruthy()
    const match = data.state === 'ready' ? data.matches[0] : null
    expect(screen.getByRole('img', { name: new RegExp(`Compatibility score ${match!.score} out of 100`) })).toBeTruthy()
    expect(screen.getByText('Built payment APIs.')).toBeTruthy()
    expect(screen.getByText('A payments API.')).toBeTruthy()
    // An empty section is shown as such, never filled in.
    expect(screen.getByText('Not provided')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Why this match' })).toBeTruthy()
    for (const reason of match!.reasons) {
      expect(screen.getByText(reason)).toBeTruthy()
    }
    expect(screen.getByText(/Contact details aren’t shared/)).toBeTruthy()
  })

  it('does not render the internal scoring breakdown', async () => {
    mockLoad.mockResolvedValue({ ok: true, data })
    renderAt(ada.profileId)
    await screen.findByRole('heading', { name: 'Ada', level: 1 })
    expect(screen.queryByText(/How the score is calculated/i)).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    // No category labels, per-category points or weight-style fractions.
    for (const label of [
      'Skill complementarity',
      'Shared project interests',
      'Project goal alignment',
      'Role compatibility',
      'Experience compatibility',
      'Teammate preferences',
    ]) {
      expect(screen.queryByText(label)).toBeNull()
    }
    expect(screen.queryByText(/\d+(\.\d+)?\s*\/\s*\d+/)).toBeNull()
  })

  it('refuses a profile id that is not among your recommendations', async () => {
    mockLoad.mockResolvedValue({ ok: true, data })
    renderAt('99999999-0000-0000-0000-000000000000')
    expect(await screen.findByText(/isn’t in your recommendations for this hackathon/)).toBeTruthy()
    expect(screen.queryByText('Ada')).toBeNull()
  })

  it('shows "matching unavailable" when the hackathon cannot be matched', async () => {
    mockLoad.mockResolvedValue({ ok: false, status: 404, message: 'Matching isn’t available for this hackathon.' })
    renderAt(ada.profileId)
    expect(await screen.findByText('Matching isn’t available for this hackathon.')).toBeTruthy()
    expect(screen.queryByText('Ada')).toBeNull()
  })

  it('requires the viewer’s own confirmed profile', async () => {
    mockLoad.mockResolvedValue({
      ok: true,
      data: { state: 'profile_required', hackathon: data.hackathon, profileStatus: 'draft' },
    })
    renderAt(ada.profileId)
    expect(await screen.findByText(/Confirm your profile to see teammate recommendations/)).toBeTruthy()
    expect(screen.queryByText('Ada')).toBeNull()
  })
})
