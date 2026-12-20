import { describe, expect, it } from 'vitest'
import type { MatchCandidate, MatchingFields } from '../../src/matching/types'
import {
  DIMENSION_WEIGHTS,
  itemsMatch,
  keywords,
  rankMatches,
  scoreExperience,
  scoreGoal,
  scoreInterests,
  scoreMatch,
  scorePreferences,
  scoreRoles,
  scoreSkills,
  stem,
  toPublicMatch,
} from './scoring'

/**
 * Deterministic scoring. The worked examples below were computed by hand from
 * the documented rules in scoring.ts; the tests pin them exactly.
 */

const empty: MatchingFields = {
  skills: [],
  projectInterests: [],
  experienceSummary: '',
  preferredRoles: [],
  hackathonGoal: '',
  teammatePreferences: '',
}

const viewer: MatchingFields = {
  skills: ['React', 'TypeScript', 'Figma'],
  projectInterests: ['Developer tools', 'Fintech'],
  experienceSummary: 'Built two React dashboards at a fintech startup.',
  preferredRoles: ['Frontend development'],
  hackathonGoal: 'Build a payments dashboard for small businesses.',
  teammatePreferences: 'A backend developer who knows databases.',
}

const candidate = (id: string, fields: Partial<MatchingFields> = {}, displayName: string | null = null): MatchCandidate => ({
  profileId: id,
  displayName,
  ...empty,
  ...fields,
})

const backendDev = candidate('b0000000-0000-0000-0000-000000000002', {
  skills: ['Python', 'PostgreSQL', 'Node.js', 'React'],
  projectInterests: ['Fintech', 'Climate'],
  experienceSummary: 'Five years building payment APIs and databases.',
  preferredRoles: ['Backend development'],
  hackathonGoal: 'Ship a payments API with a simple dashboard.',
  teammatePreferences: 'A frontend person comfortable with React.',
})

const dim = (match: ReturnType<typeof scoreMatch>, key: string) => match.dimensions.find((d) => d.key === key)!

describe('weights', () => {
  it('match the approved weights and total 100', () => {
    expect(DIMENSION_WEIGHTS).toEqual({ skills: 30, interests: 20, goal: 20, roles: 15, experience: 10, preferences: 5 })
    expect(Object.values(DIMENSION_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100)
  })
})

describe('worked example: complementary backend developer (78)', () => {
  const match = scoreMatch(viewer, backendDev)

  it('scores every dimension exactly', () => {
    // skills: 3 new (Python, PostgreSQL, Node.js) + shared React -> 0.75 + 0.25 = 1.0 -> 30
    expect(dim(match, 'skills').points).toBe(30)
    // interests: 1 shared (Fintech) of the 2 needed -> 0.5 -> 10
    expect(dim(match, 'interests').points).toBe(10)
    // goal: shared "payment", "dashboard" = 2 of 3 -> 13.3
    expect(dim(match, 'goal').points).toBe(13.3)
    // roles: Backend development is a role the viewer doesn't cover -> 15
    expect(dim(match, 'roles').points).toBe(15)
    // experience: mentions "payment" (1 of 2 needed) -> 5
    expect(dim(match, 'experience').points).toBe(5)
    // preferences: viewer wants backend + database (2 = full), candidate wants frontend + react (2 = full) -> 5
    expect(dim(match, 'preferences').points).toBe(5)
    // 30 + 10 + 13.333 + 15 + 5 + 5 = 78.333 -> 78
    expect(match.score).toBe(78)
    expect(match.tier).toBe('strong')
  })

  it('explains the strongest reasons from the actual profile data', () => {
    expect(match.reasons).toEqual([
      'Brings skills you don’t list (Python, PostgreSQL, Node.js) and shares React with you.',
      'Prefers a role you don’t cover: Backend development.',
      'Your hackathon goals both mention “payment”, “dashboard”.',
    ])
    expect(match.relevantSkills).toEqual(['Python', 'PostgreSQL', 'Node.js', 'React'])
  })

  it('is reproducible: identical input gives identical output', () => {
    expect(scoreMatch(viewer, backendDev)).toEqual(match)
    expect(JSON.stringify(scoreMatch(structuredClone(viewer), structuredClone(backendDev)))).toBe(JSON.stringify(match))
  })
})

describe('missing information', () => {
  it('a sparse profile earns points only for the evidence it has (14)', () => {
    const sparse = candidate('c0000000-0000-0000-0000-000000000003', {
      skills: ['React'],
      preferredRoles: ['Frontend development'],
    })
    const match = scoreMatch(viewer, sparse)
    // skills: only the shared React -> 0.25 -> 7.5; roles: same role -> 0.4 -> 6
    expect(dim(match, 'skills').points).toBe(7.5)
    expect(dim(match, 'roles').points).toBe(6)
    for (const key of ['interests', 'goal', 'experience']) {
      expect(dim(match, key).available).toBe(false)
      expect(dim(match, key).points).toBe(0)
    }
    // round(13.5) = 14
    expect(match.score).toBe(14)
    expect(match.tier).toBe('possible')
    expect(match.reasons).toEqual(['Limited overlap based on what both profiles include so far.'])
  })

  it('a completely empty candidate scores 0 and nothing is claimed about them', () => {
    const match = scoreMatch(viewer, candidate('d0000000-0000-0000-0000-000000000004'))
    expect(match.score).toBe(0)
    expect(match.dimensions.every((d) => !d.available && d.points === 0)).toBe(true)
    expect(match.relevantSkills).toEqual([])
  })

  it('a viewer with no skills cannot get skill points, and is told why', () => {
    const result = scoreSkills({ ...viewer, skills: [] }, backendDev)
    expect(result.available).toBe(false)
    expect(result.score).toBe(0)
    expect(result.explanation).toBe('Add skills to your profile to compare skills.')
  })

  it('never produces NaN or values outside 0-100', () => {
    const cases = [empty, viewer, { ...empty, teammatePreferences: 'anyone' }]
    for (const v of cases) {
      for (const c of [backendDev, candidate('e1'), candidate('e2', { skills: ['  ', ''] })]) {
        const m = scoreMatch(v, c)
        expect(Number.isInteger(m.score)).toBe(true)
        expect(m.score).toBeGreaterThanOrEqual(0)
        expect(m.score).toBeLessThanOrEqual(100)
        for (const d of m.dimensions) {
          expect(d.points).toBeGreaterThanOrEqual(0)
          expect(d.points).toBeLessThanOrEqual(d.maxPoints)
        }
      }
    }
  })
})

describe('missing-information explanations', () => {
  it('says skill fit could not be assessed rather than implying a poor match', () => {
    expect(scoreSkills(empty, empty).explanation).toBe('Neither profile lists skills yet, so skill fit couldn’t be assessed.')
    expect(scoreSkills(viewer, empty).explanation).toBe('They haven’t listed any skills yet, so skill fit couldn’t be assessed.')
    expect(scoreSkills(empty, backendDev).explanation).toBe('Add skills to your profile to compare skills.')
    for (const result of [scoreSkills(empty, empty), scoreSkills(viewer, empty), scoreSkills(empty, backendDev)]) {
      expect(result.available).toBe(false)
      expect(result.score).toBe(0)
    }
  })

  it('explains missing interests and a genuine lack of overlap differently', () => {
    expect(scoreInterests(empty, empty).explanation).toBe(
      'Neither profile lists project interests yet, so shared interests couldn’t be assessed.',
    )
    expect(scoreInterests(viewer, empty).explanation).toBe(
      'They haven’t listed any project interests yet, so shared interests couldn’t be assessed.',
    )
    expect(scoreInterests(empty, backendDev).explanation).toBe('Add project interests to your profile to compare interests.')
    expect(scoreInterests(viewer, { ...empty, projectInterests: ['Climate'] }).explanation).toBe(
      'Your project interests don’t overlap.',
    )
  })

  it('explains missing goals and a genuine lack of overlap differently', () => {
    expect(scoreGoal(empty, empty).explanation).toBe(
      'Neither profile describes a hackathon goal yet, so goal alignment couldn’t be assessed.',
    )
    expect(scoreGoal(viewer, empty).explanation).toBe(
      'They haven’t described a hackathon goal yet, so goal alignment couldn’t be assessed.',
    )
    expect(scoreGoal(empty, backendDev).explanation).toBe('Add your hackathon goal to your profile to compare goals.')
    expect(scoreGoal(viewer, { ...empty, hackathonGoal: 'Grow a community garden.' }).explanation).toBe(
      'Your hackathon goals don’t mention the same topics yet.',
    )
  })

  it('explains missing roles', () => {
    expect(scoreRoles(empty, empty).explanation).toBe('Neither profile lists preferred roles yet, so role fit couldn’t be assessed.')
    expect(scoreRoles(viewer, empty).explanation).toBe('They haven’t listed a preferred role yet, so role fit couldn’t be assessed.')
    expect(scoreRoles(empty, backendDev).explanation).toBe('Add your preferred roles to your profile to compare roles.')
  })

  it('distinguishes missing experience information from a completed comparison with no overlap', () => {
    // Missing information: fit could not be assessed.
    expect(scoreExperience(viewer, empty).explanation).toBe(
      'They haven’t described their building experience yet, so experience fit couldn’t be assessed.',
    )
    expect(scoreExperience(empty, backendDev).explanation).toBe(
      'Add a hackathon goal or project interests to your profile to compare experience.',
    )
    // Both profiles have the information; the comparison ran and found nothing.
    const result = scoreExperience(viewer, { ...empty, experienceSummary: 'Organised community meetups.' })
    expect(result.available).toBe(true)
    expect(result.score).toBe(0)
    expect(result.explanation).toBe(
      'Their building experience doesn’t mention anything from your goal or project interests, so no relevant overlap was found.',
    )
    expect(result.explanation).not.toMatch(/couldn’t be assessed/)
    expect(result.explanation).not.toBe('Their experience doesn’t mention your goal or interests.')
  })

  it('explains missing teammate preferences and a genuine lack of overlap differently', () => {
    expect(scorePreferences(empty, empty).explanation).toBe(
      'Neither profile lists teammate preferences yet, so teammate fit couldn’t be assessed.',
    )
    expect(scorePreferences(empty, backendDev).explanation).toBe(
      'Add what you’re looking for in teammates to your profile to compare preferences.',
    )
    expect(scorePreferences(viewer, empty).explanation).toBe(
      'They haven’t described what they’re looking for in teammates yet, so teammate fit couldn’t be assessed.',
    )
    expect(
      scorePreferences(
        { ...empty, teammatePreferences: 'A backend developer.' },
        { ...empty, teammatePreferences: 'A patient designer.' },
      ).explanation,
    ).toBe('Their profile doesn’t include enough detail to compare teammate preferences.')
    expect(
      scorePreferences(
        { ...empty, teammatePreferences: 'A backend developer.' },
        { ...empty, skills: ['Watercolor'], teammatePreferences: 'A backend developer.' },
      ).explanation,
    ).toBe('Neither side’s teammate preferences mention anything in the other profile yet.')
  })
})

describe('roles', () => {
  const v = { ...empty, preferredRoles: ['Frontend development'] }
  it('scores open and undecided roles as partial matches', () => {
    expect(scoreRoles(v, { ...empty, preferredRoles: ["I'm open to different roles"] }).score).toBe(0.7)
    expect(scoreRoles(v, { ...empty, preferredRoles: ["I'm not sure yet"] }).score).toBe(0.5)
    expect(scoreRoles(v, { ...empty, preferredRoles: ['Frontend development'] }).score).toBe(0.4)
    expect(scoreRoles(v, { ...empty, preferredRoles: ['Backend development'] }).score).toBe(1)
  })

  it('does not mistake "Open source contributor" for being open to any role', () => {
    const result = scoreRoles(v, { ...empty, preferredRoles: ['Open source contributor'] })
    expect(result.score).toBe(1)
    expect(result.explanation).toBe('Prefers a role you don’t cover: Open source contributor.')
  })
})

describe('grounded explanations', () => {
  it('names only skills the candidate actually lists', () => {
    const result = scoreSkills({ ...empty, skills: ['Go', 'Kubernetes'] }, { ...empty, skills: ['Rust'] })
    expect(result.explanation).toBe('Brings skills you don’t list: Rust.')
    expect(result.explanation).not.toMatch(/Go|Kubernetes/)
  })

  it('quotes only keywords present in both texts', () => {
    const match = scoreMatch(viewer, backendDev)
    const goal = dim(match, 'goal').explanation
    for (const quoted of goal.match(/“([^”]+)”/g) ?? []) {
      const word = quoted.slice(1, -1)
      expect(keywords(viewer.hackathonGoal)).toContain(word)
      expect(keywords(backendDev.hackathonGoal)).toContain(word)
    }
  })
})

describe('text matching helpers', () => {
  it('matches equivalent list items and rejects different ones', () => {
    expect(itemsMatch('React', 'React.js')).toBe(true)
    expect(itemsMatch('design', 'UI/UX design')).toBe(true)
    expect(itemsMatch('Frontend development', 'Backend development')).toBe(false)
    expect(itemsMatch('C++', 'C#')).toBe(false)
  })

  it('folds simple plurals deterministically', () => {
    expect(stem('apps')).toBe('app')
    expect(stem('libraries')).toBe('library')
    expect(stem('css')).toBe('css')
  })

  it('drops filler words from keywords', () => {
    expect(keywords('I want to build something really great for the hackathon')).toEqual([])
  })
})

describe('toPublicMatch', () => {
  it('keeps the participant-facing fields and drops the internal breakdown', () => {
    const scored = scoreMatch(viewer, backendDev)
    const publicMatch = toPublicMatch(scored)
    expect(publicMatch).toEqual({
      candidate: scored.candidate,
      score: scored.score,
      tier: scored.tier,
      reasons: scored.reasons,
      relevantSkills: scored.relevantSkills,
    })
    expect((publicMatch as Record<string, unknown>).dimensions).toBeUndefined()
    expect(JSON.stringify(publicMatch)).not.toContain('dimensions')
    expect(JSON.stringify(publicMatch)).not.toContain('Skill complementarity')
  })
})

describe('rankMatches', () => {
  it('orders strongest first, breaks ties by profile id, and never includes the viewer', () => {
    const viewerId = 'a0000000-0000-0000-0000-000000000001'
    const twinA = candidate('f0000000-0000-0000-0000-00000000000b', { skills: ['Rust'] })
    const twinB = candidate('f0000000-0000-0000-0000-00000000000a', { skills: ['Rust'] })
    const self = candidate(viewerId, viewer)
    const ranked = rankMatches(viewer, viewerId, [twinA, self, backendDev, twinB])
    expect(ranked.map((m) => m.candidate.profileId)).toEqual([
      backendDev.profileId,
      twinB.profileId,
      twinA.profileId,
    ])
    expect(ranked.some((m) => m.candidate.profileId === viewerId)).toBe(false)
  })

  it('returns an empty list when there are no candidates', () => {
    expect(rankMatches(viewer, 'me', [])).toEqual([])
  })
})
