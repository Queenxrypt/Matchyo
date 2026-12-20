/**
 * Deterministic, explainable teammate compatibility scoring (Stage 5).
 *
 * Pure functions: the same two profiles always give the same score, reasons
 * and breakdown. No LLM, no randomness, no clock. Every explanation is built
 * from the two profiles' actual data — a skill, interest or role is only ever
 * named if it appears in that profile.
 *
 * Six weighted dimensions (total 100 points):
 *   skills       30  Skill complementarity: skills they bring that you don't
 *                    list (up to 3 count fully), plus some shared ground.
 *   interests    20  Shared project interests (2 shared items = full).
 *   goal         20  Hackathon goal alignment: shared key terms (3 = full).
 *   roles        15  Role compatibility: a role you don't cover scores best,
 *                    an open/undecided role partly, the same role least.
 *   experience   10  Their building experience mentions terms from your goal
 *                    or project interests (2 terms = full).
 *   preferences   5  Each side's teammate preferences mention terms found in
 *                    the other's profile (2 terms = full), averaged.
 *
 * Missing information: a dimension that needs a field either profile left
 * empty is marked unavailable and earns 0 points. Nothing is guessed, so a
 * sparse profile scores lower rather than being credited with evidence it
 * does not have. The final score is round(sum of points), clamped to 0-100.
 */

import type {
  DimensionScore,
  Match,
  MatchCandidate,
  MatchDimensionKey,
  MatchingFields,
  ScoredMatch,
} from '../../src/matching/types.js'

export const DIMENSION_WEIGHTS: Record<MatchDimensionKey, number> = {
  skills: 30,
  interests: 20,
  goal: 20,
  roles: 15,
  experience: 10,
  preferences: 5,
}

const DIMENSION_LABELS: Record<MatchDimensionKey, string> = {
  skills: 'Skill complementarity',
  interests: 'Shared project interests',
  goal: 'Project goal alignment',
  roles: 'Role compatibility',
  experience: 'Experience compatibility',
  preferences: 'Teammate preferences',
}

/* ------------------------------------------------------------ text helpers */

/** Words too common to signal anything about a match. */
const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'about', 'are', 'was', 'were', 'been',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'our', 'their', 'they', 'them', 'who', 'what',
  'which', 'when', 'where', 'how', 'why', 'can', 'could', 'would', 'should', 'will', 'just', 'also',
  'very', 'really', 'more', 'most', 'some', 'any', 'all', 'one', 'two', 'out', 'own', 'its', 'it',
  'want', 'wants', 'like', 'love', 'build', 'building', 'built', 'make', 'making', 'work', 'working',
  'something', 'someone', 'thing', 'things', 'people', 'person', 'team', 'teams', 'teammate',
  'teammates', 'hackathon', 'project', 'projects', 'idea', 'ideas', 'good', 'great', 'new', 'get',
  'use', 'using', 'used', 'well', 'able', 'help', 'year', 'years', 'time', 'lot', 'lots', 'much',
  'many', 'other', 'others', 'than', 'then', 'there', 'here', 'such', 'each', 'both', 'over', 'only',
  'yet', 'sure', 'experience', 'looking', 'hoping', 'hope', 'find', 'know', 'way', 'etc',
])

/** Generic words ignored when deciding whether two list items name the same thing. */
const GENERIC_ITEM_WORDS = new Set(['and', 'the', 'of', 'with', 'in', 'for', 'development', 'developer', 'dev', 'engineering', 'engineer'])

/** Light, deterministic plural folding: "apps" -> "app", "libraries" -> "library". */
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1)
  return word
}

/** Lowercase, punctuation to spaces (keeping + and # for C++/C#), collapsed whitespace. */
export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim()
}

function itemTokens(item: string): string[] {
  const tokens = normalizeText(item).split(' ').filter(Boolean).map(stem)
  const specific = tokens.filter((token) => !GENERIC_ITEM_WORDS.has(token))
  return specific.length > 0 ? specific : tokens
}

/**
 * Two list items match when they normalise to the same text, or when every
 * meaningful word of one appears in the other ("React" ~ "React.js",
 * "design" ~ "UI/UX design"; "Frontend development" !~ "Backend development").
 */
export function itemsMatch(a: string, b: string): boolean {
  const ta = itemTokens(a)
  const tb = itemTokens(b)
  if (ta.length === 0 || tb.length === 0) return false
  if (ta.join(' ') === tb.join(' ')) return true
  const sa = new Set(ta)
  const sb = new Set(tb)
  return ta.every((t) => sb.has(t)) || tb.every((t) => sa.has(t))
}

/** Unique, non-blank items in their original wording and order. */
function cleanItems(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of items) {
    const trimmed = item.trim()
    const key = normalizeText(trimmed)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out
}

/** Distinct meaningful keywords of a free-text field, in order of first appearance. */
export function keywords(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of normalizeText(text).split(' ')) {
    if (!raw || /^\d+$/.test(raw)) continue
    const word = stem(raw)
    if (word.length < 3 || STOPWORDS.has(word) || STOPWORDS.has(raw) || seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  return out
}

/** Keywords of `text` that also appear in `other`, in `text` order. */
function sharedKeywords(text: string, other: string): string[] {
  const otherSet = new Set(keywords(other))
  return keywords(text).filter((word) => otherSet.has(word))
}

function quoteList(words: readonly string[], max = 3): string {
  return words.slice(0, max).map((word) => `“${word}”`).join(', ')
}

function list(items: readonly string[], max = 3): string {
  return items.slice(0, max).join(', ')
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))

/* ------------------------------------------------------------ dimensions */

type DimensionResult = { score: number; available: boolean; explanation: string; positive: boolean }

const unavailable = (explanation: string): DimensionResult => ({
  score: 0,
  available: false,
  explanation,
  positive: false,
})

export function scoreSkills(viewer: MatchingFields, candidate: MatchingFields): DimensionResult & {
  complementary: string[]
  shared: string[]
} {
  const mine = cleanItems(viewer.skills)
  const theirs = cleanItems(candidate.skills)
  if (mine.length === 0 || theirs.length === 0) {
    return {
      ...unavailable(
        mine.length === 0 && theirs.length === 0
          ? 'Neither profile lists skills yet, so skill fit couldn’t be assessed.'
          : theirs.length === 0
            ? 'They haven’t listed any skills yet, so skill fit couldn’t be assessed.'
            : 'Add skills to your profile to compare skills.',
      ),
      complementary: theirs,
      shared: [],
    }
  }
  const shared = theirs.filter((skill) => mine.some((own) => itemsMatch(own, skill)))
  const complementary = theirs.filter((skill) => !shared.includes(skill))
  const score = 0.75 * (Math.min(complementary.length, 3) / 3) + 0.25 * (shared.length > 0 ? 1 : 0)
  let explanation: string
  if (complementary.length > 0 && shared.length > 0) {
    explanation = `Brings skills you don’t list (${list(complementary)}) and shares ${list(shared, 2)} with you.`
  } else if (complementary.length > 0) {
    explanation = `Brings skills you don’t list: ${list(complementary)}.`
  } else {
    explanation = `Lists the same skills as you (${list(shared)}), so adds little new.`
  }
  return { score, available: true, explanation, positive: complementary.length > 0, complementary, shared }
}

export function scoreInterests(viewer: MatchingFields, candidate: MatchingFields): DimensionResult {
  const mine = cleanItems(viewer.projectInterests)
  const theirs = cleanItems(candidate.projectInterests)
  if (mine.length === 0 || theirs.length === 0) {
    return unavailable(
      mine.length === 0 && theirs.length === 0
        ? 'Neither profile lists project interests yet, so shared interests couldn’t be assessed.'
        : theirs.length === 0
          ? 'They haven’t listed any project interests yet, so shared interests couldn’t be assessed.'
          : 'Add project interests to your profile to compare interests.',
    )
  }
  const shared = theirs.filter((interest) => mine.some((own) => itemsMatch(own, interest)))
  if (shared.length === 0) {
    return { score: 0, available: true, explanation: 'Your project interests don’t overlap.', positive: false }
  }
  return {
    score: clamp01(shared.length / 2),
    available: true,
    explanation: `You share interests in ${list(shared)}.`,
    positive: true,
  }
}

export function scoreGoal(viewer: MatchingFields, candidate: MatchingFields): DimensionResult {
  if (!viewer.hackathonGoal.trim() || !candidate.hackathonGoal.trim()) {
    const viewerHas = viewer.hackathonGoal.trim().length > 0
    const candidateHas = candidate.hackathonGoal.trim().length > 0
    return unavailable(
      !viewerHas && !candidateHas
        ? 'Neither profile describes a hackathon goal yet, so goal alignment couldn’t be assessed.'
        : !candidateHas
          ? 'They haven’t described a hackathon goal yet, so goal alignment couldn’t be assessed.'
          : 'Add your hackathon goal to your profile to compare goals.',
    )
  }
  const shared = sharedKeywords(candidate.hackathonGoal, viewer.hackathonGoal)
  if (shared.length === 0) {
    return { score: 0, available: true, explanation: 'Your hackathon goals don’t mention the same topics yet.', positive: false }
  }
  return {
    score: clamp01(shared.length / 3),
    available: true,
    explanation: `Your hackathon goals both mention ${quoteList(shared)}.`,
    positive: true,
  }
}

// "I'm open to different roles", "flexible", "any role" — but not e.g. "Open source contributor".
const isOpenRole = (role: string) =>
  /\b(open to|flexible|any role|anything|whatever)\b/.test(normalizeText(role))
const isUndecidedRole = (role: string) => /\b(not sure|unsure|undecided|don t know)\b/.test(normalizeText(role))

export function scoreRoles(viewer: MatchingFields, candidate: MatchingFields): DimensionResult {
  const mine = cleanItems(viewer.preferredRoles)
  const theirs = cleanItems(candidate.preferredRoles)
  if (mine.length === 0 || theirs.length === 0) {
    return unavailable(
      mine.length === 0 && theirs.length === 0
        ? 'Neither profile lists preferred roles yet, so role fit couldn’t be assessed.'
        : theirs.length === 0
          ? 'They haven’t listed a preferred role yet, so role fit couldn’t be assessed.'
          : 'Add your preferred roles to your profile to compare roles.',
    )
  }
  const concrete = (roles: string[]) => roles.filter((role) => !isOpenRole(role) && !isUndecidedRole(role))
  const myConcrete = concrete(mine)
  const theirConcrete = concrete(theirs)
  const newRoles = theirConcrete.filter((role) => !myConcrete.some((own) => itemsMatch(own, role)))
  if (newRoles.length > 0) {
    return {
      score: 1,
      available: true,
      explanation: `Prefers a role you don’t cover: ${list(newRoles, 2)}.`,
      positive: true,
    }
  }
  if (theirs.some(isOpenRole)) {
    return { score: 0.7, available: true, explanation: 'Open to different roles.', positive: true }
  }
  if (theirs.some(isUndecidedRole) && theirConcrete.length === 0) {
    return { score: 0.5, available: true, explanation: 'Hasn’t settled on a role yet.', positive: false }
  }
  return {
    score: 0.4,
    available: true,
    explanation: `Prefers the same role as you (${list(theirConcrete, 2)}).`,
    positive: false,
  }
}

export function scoreExperience(viewer: MatchingFields, candidate: MatchingFields): DimensionResult {
  const yourFocus = [viewer.hackathonGoal, ...viewer.projectInterests].join(' ')
  if (!candidate.experienceSummary.trim()) {
    return unavailable('They haven’t described their building experience yet, so experience fit couldn’t be assessed.')
  }
  if (!yourFocus.trim()) {
    return unavailable('Add a hackathon goal or project interests to your profile to compare experience.')
  }
  const shared = sharedKeywords(candidate.experienceSummary, yourFocus)
  if (shared.length === 0) {
    return {
      score: 0,
      available: true,
      explanation:
        'Their building experience doesn’t mention anything from your goal or project interests, so no relevant overlap was found.',
      positive: false,
    }
  }
  return {
    score: clamp01(shared.length / 2),
    available: true,
    explanation: `Their experience mentions ${quoteList(shared)}, related to your goal or interests.`,
    positive: true,
  }
}

function describe(fields: MatchingFields): string {
  return [
    ...fields.skills,
    ...fields.preferredRoles,
    ...fields.projectInterests,
    fields.experienceSummary,
    fields.hackathonGoal,
  ].join(' ')
}

export function scorePreferences(viewer: MatchingFields, candidate: MatchingFields): DimensionResult {
  const directions: Array<{ fit: number; words: string[]; mine: boolean }> = []
  const viewerHasPrefs = viewer.teammatePreferences.trim().length > 0
  const candidateHasPrefs = candidate.teammatePreferences.trim().length > 0
  const candidateHasDetail = describe(candidate).trim().length > 0
  const viewerHasDetail = describe(viewer).trim().length > 0
  if (viewerHasPrefs && candidateHasDetail) {
    const words = sharedKeywords(viewer.teammatePreferences, describe(candidate))
    directions.push({ fit: clamp01(words.length / 2), words, mine: true })
  }
  if (candidateHasPrefs && viewerHasDetail) {
    const words = sharedKeywords(candidate.teammatePreferences, describe(viewer))
    directions.push({ fit: clamp01(words.length / 2), words, mine: false })
  }
  if (directions.length === 0) {
    return unavailable(
      !viewerHasPrefs && !candidateHasPrefs
        ? 'Neither profile lists teammate preferences yet, so teammate fit couldn’t be assessed.'
        : !viewerHasPrefs
          ? 'Add what you’re looking for in teammates to your profile to compare preferences.'
          : !candidateHasPrefs
            ? 'They haven’t described what they’re looking for in teammates yet, so teammate fit couldn’t be assessed.'
            : 'Their profile doesn’t include enough detail to compare teammate preferences.',
    )
  }
  const score = directions.reduce((sum, d) => sum + d.fit, 0) / directions.length
  const yours = directions.find((d) => d.mine && d.words.length > 0)
  const theirs = directions.find((d) => !d.mine && d.words.length > 0)
  let explanation: string
  if (yours && theirs) {
    explanation = `Fits what you’re looking for (${quoteList(yours.words, 2)}), and you fit theirs (${quoteList(theirs.words, 2)}).`
  } else if (yours) {
    explanation = `Fits what you’re looking for in a teammate: ${quoteList(yours.words)}.`
  } else if (theirs) {
    explanation = `You fit what they’re looking for in a teammate: ${quoteList(theirs.words)}.`
  } else {
    explanation = 'Neither side’s teammate preferences mention anything in the other profile yet.'
  }
  return { score, available: true, explanation, positive: score > 0 }
}

/* ------------------------------------------------------------ total */

function tierOf(score: number): Match['tier'] {
  if (score >= 70) return 'strong'
  if (score >= 45) return 'good'
  return 'possible'
}

/** Scores one candidate against the viewer. Deterministic. Internal: includes the per-category breakdown. */
export function scoreMatch(viewer: MatchingFields, candidate: MatchCandidate): ScoredMatch {
  const skills = scoreSkills(viewer, candidate)
  const results: Record<MatchDimensionKey, DimensionResult> = {
    skills,
    interests: scoreInterests(viewer, candidate),
    goal: scoreGoal(viewer, candidate),
    roles: scoreRoles(viewer, candidate),
    experience: scoreExperience(viewer, candidate),
    preferences: scorePreferences(viewer, candidate),
  }

  let raw = 0
  const dimensions: DimensionScore[] = (Object.keys(DIMENSION_WEIGHTS) as MatchDimensionKey[]).map((key) => {
    const result = results[key]
    const exact = DIMENSION_WEIGHTS[key] * clamp01(result.score)
    raw += exact
    return {
      key,
      label: DIMENSION_LABELS[key],
      maxPoints: DIMENSION_WEIGHTS[key],
      points: Math.round(exact * 10) / 10,
      available: result.available,
      explanation: result.explanation,
    }
  })

  const score = Math.max(0, Math.min(100, Math.round(raw)))

  // Reasons: positive, available dimensions, highest points first (ties keep
  // the fixed dimension order, so the order is deterministic).
  const reasons = dimensions
    .filter((d) => d.available && d.points > 0 && results[d.key].positive)
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((d) => d.explanation)

  return {
    candidate,
    score,
    tier: tierOf(score),
    reasons: reasons.length > 0 ? reasons : ['Limited overlap based on what both profiles include so far.'],
    relevantSkills: [...skills.complementary, ...skills.shared].slice(0, 6),
    dimensions,
  }
}

/**
 * Ranks candidates for the viewer: strongest first, ties broken by profile
 * id so the order is reproducible. The viewer's own profile is always
 * excluded, even if it were ever passed in. Internal: results carry the
 * per-category breakdown; strip it with toPublicMatch() before responding.
 */
export function rankMatches(
  viewer: MatchingFields,
  viewerProfileId: string,
  candidates: readonly MatchCandidate[],
): ScoredMatch[] {
  return candidates
    .filter((candidate) => candidate.profileId !== viewerProfileId)
    .map((candidate) => scoreMatch(viewer, candidate))
    .sort((a, b) => b.score - a.score || (a.candidate.profileId < b.candidate.profileId ? -1 : a.candidate.profileId > b.candidate.profileId ? 1 : 0))
}

/** The participant-facing form of a scored match: everything except the internal breakdown. */
export function toPublicMatch(match: ScoredMatch): Match {
  return {
    candidate: match.candidate,
    score: match.score,
    tier: match.tier,
    reasons: match.reasons,
    relevantSkills: match.relevantSkills,
  }
}
