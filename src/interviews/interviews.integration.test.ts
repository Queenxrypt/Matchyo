import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { readPublicEnv } from '../lib/env'
import type { ExtractionClaimRow } from '../lib/database.types'

/**
 * Live tests for the Stage 4 interview transition functions and the
 * extraction claim mechanism (npm run test:integration). Requires
 * migrations 0001-0006 to be applied, plus migration 0007 for the explicit
 * follow-up-cap validation error (without 0007, the third-follow-up check
 * fails with constraint error 23514 instead of the expected 22023).
 *
 * Isolation strategy: every test uses its own clearly labelled disposable
 * account (matchyo-e2e-i<n>-<timestamp>@example.com). All writes go through
 * the SECURITY DEFINER transition functions under that account's session JWT,
 * so ownership is enforced for real. No hackathon listing is created or
 * modified: memberships are joined to an existing published, joinable listing
 * and the listing row itself is never written to. If no such listing exists,
 * the flow tests skip (matching the existing hackathons suite's behaviour).
 *
 * Cleanup: client-side deletes are impossible by design, so the accounts are
 * reported for removal; deleting them from auth.users cascades to profiles,
 * memberships, interviews, messages and participant_profiles.
 *
 * Timing: the cooldown and claim-expiry tests wait for real time to pass
 * (30 s cooldown, 90 s claim TTL) because no clock manipulation is possible
 * through the client API. These two tests carry extended timeouts.
 */

const env = readPublicEnv()
if (!env.ok) throw new Error(`Supabase env missing: ${env.missing.join(', ')}`)
const { supabaseUrl, supabasePublishableKey } = env.env

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

function client(): SupabaseClient {
  return createClient(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storage: memoryStorage() },
  })
}

const stamp = Date.now()

async function newUser(tag: string): Promise<{ client: SupabaseClient; userId: string }> {
  const email = `matchyo-e2e-i${tag}-${stamp}@example.com`
  const password = `e2e-${crypto.randomUUID()}`
  const userClient = client()
  const { data, error } = await userClient.auth.signUp({ email, password })
  expect(error).toBeNull()
  console.info(`[integration] test account: ${email}`)
  return { client: userClient, userId: data.user!.id }
}

type PostgrestError = { code?: string | null; message?: string | null } | null

type RpcReply<T> = { data: T | null; error: PostgrestError }

async function rpc<T>(userClient: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<RpcReply<T>> {
  return (await userClient.rpc(fn as never, args as never)) as RpcReply<T>
}

type Listing = {
  id: string
  slug: string
  status: string
  membership_closed: boolean
  registration_deadline: string | null
  ends_at: string | null
}

type Message = {
  id: string
  interview_id: string
  sequence_number: number
  role: 'question' | 'answer'
  core_index: number
  follow_up_index: number
  content: string
}

const EMPTY_FIELDS = {
  p_skills: [] as string[],
  p_project_interests: [] as string[],
  p_experience_summary: '',
  p_preferred_roles: [] as string[],
  p_hackathon_goal: '',
  p_teammate_preferences: '',
}

const ONE_FIELD = {
  p_skills: ['TypeScript'],
  p_project_interests: [] as string[],
  p_experience_summary: '',
  p_preferred_roles: [] as string[],
  p_hackathon_goal: '',
  p_teammate_preferences: '',
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('Interview transition functions and extraction claims (live)', () => {
  const anon = client()
  let joinable: Listing | null = null
  let phaseA: { client: SupabaseClient; userId: string } | null = null

  beforeAll(async () => {
    // Find an existing published, joinable listing for the flow tests. The
    // listing is only ever read; memberships are joined, never inserted over.
    const { data, error } = await anon.from('hackathons').select('*').eq('status', 'published')
    expect(error).toBeNull()
    const now = Date.now()
    joinable =
      (data as Listing[] | null)?.find(
        (h) =>
          !h.membership_closed &&
          (!h.registration_deadline || new Date(h.registration_deadline).getTime() > now) &&
          (!h.ends_at || new Date(h.ends_at).getTime() > now),
      ) ?? null
    if (joinable) console.info(`[integration] using listing: ${joinable.slug}`)

    phaseA = await newUser('0')
  })

  /* ---------------------------------------------------------- access rules */

  it('refuses anonymous execution of every client-callable function', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ['interview_start', { p_membership_id: crypto.randomUUID(), p_first_question: 'q' }],
      ['interview_append_answer', { p_interview_id: crypto.randomUUID(), p_question_message_id: crypto.randomUUID(), p_content: 'a' }],
      ['interview_append_question', { p_interview_id: crypto.randomUUID(), p_core_index: 0, p_follow_up_index: 0, p_content: 'q' }],
      ['interview_complete', { p_interview_id: crypto.randomUUID() }],
      ['profile_upsert_draft', { p_membership_id: crypto.randomUUID(), p_interview_id: crypto.randomUUID(), ...EMPTY_FIELDS }],
      ['extraction_claim', { p_interview_id: crypto.randomUUID() }],
      ['extraction_complete', { p_interview_id: crypto.randomUUID(), p_claim_token: crypto.randomUUID(), ...EMPTY_FIELDS }],
      ['extraction_fail', { p_interview_id: crypto.randomUUID(), p_claim_token: crypto.randomUUID() }],
      ['profile_edit', { p_profile_id: crypto.randomUUID(), ...EMPTY_FIELDS }],
      ['profile_confirm', { p_profile_id: crypto.randomUUID() }],
      ['participant_profile_status', { p_hackathon_id: null }],
    ]
    for (const [fn, args] of calls) {
      const { error } = await rpc<unknown>(anon, fn, args)
      expect(error, fn).not.toBeNull()
      expect(error!.code, fn).toBe('42501')
    }
  })

  it('enforces ownership for every transition function', async () => {
    const userClient = phaseA!.client
    const calls: Array<[string, Record<string, unknown>]> = [
      ['interview_start', { p_membership_id: crypto.randomUUID(), p_first_question: 'q' }],
      ['interview_append_answer', { p_interview_id: crypto.randomUUID(), p_question_message_id: crypto.randomUUID(), p_content: 'a' }],
      ['interview_append_question', { p_interview_id: crypto.randomUUID(), p_core_index: 0, p_follow_up_index: 0, p_content: 'q' }],
      ['interview_complete', { p_interview_id: crypto.randomUUID() }],
      ['profile_upsert_draft', { p_membership_id: crypto.randomUUID(), p_interview_id: crypto.randomUUID(), ...EMPTY_FIELDS }],
      ['extraction_claim', { p_interview_id: crypto.randomUUID() }],
      ['extraction_complete', { p_interview_id: crypto.randomUUID(), p_claim_token: crypto.randomUUID(), ...EMPTY_FIELDS }],
      ['extraction_fail', { p_interview_id: crypto.randomUUID(), p_claim_token: crypto.randomUUID() }],
      ['profile_edit', { p_profile_id: crypto.randomUUID(), ...EMPTY_FIELDS }],
      ['profile_confirm', { p_profile_id: crypto.randomUUID() }],
    ]
    for (const [fn, args] of calls) {
      const { error } = await rpc<unknown>(userClient, fn, args)
      expect(error, fn).not.toBeNull()
      expect(error!.code, fn).toBe('42501')
    }
  })

  it('shows no interviews, transcripts or profiles to a fresh participant', async () => {
    const userClient = phaseA!.client
    for (const table of ['interviews', 'interview_messages', 'participant_profiles']) {
      const { data, error } = await userClient.from(table).select('id')
      expect(error, table).toBeNull()
      expect(data, table).toEqual([])
    }
  })

  it('returns no admin status rows for non-admins', async () => {
    const { data, error } = await rpc<unknown[]>(phaseA!.client, 'participant_profile_status', {
      p_hackathon_id: null,
    })
    expect(error).toBeNull()
    expect(data ?? []).toEqual([])
  })

  it('refuses direct table writes to the interview tables', async () => {
    const userClient = phaseA!.client
    const { error: interviewError } = await userClient
      .from('interviews')
      .insert({ membership_id: crypto.randomUUID() })
    expect(interviewError).not.toBeNull()
    expect(interviewError!.code).toBe('42501')

    const { error: profileError } = await userClient.from('participant_profiles').insert({
      membership_id: crypto.randomUUID(),
      interview_id: crypto.randomUUID(),
    })
    expect(profileError).not.toBeNull()
    expect(profileError!.code).toBe('42501')
  })

  /* ------------------------------------------------------------ flow tests */

  /** Runs a flow test against its own fresh account, or skips when no published joinable listing exists. */
  function flowTest(name: string, fn: () => Promise<void>, timeout?: number) {
    it(name, async (ctx) => {
      if (!joinable) return ctx.skip()
      await fn()
    }, timeout)
  }

  async function joinListing(userClient: SupabaseClient, userId: string): Promise<string> {
    const { error } = await userClient
      .from('hackathon_memberships')
      .insert({ hackathon_id: joinable!.id, user_id: userId })
    expect(error).toBeNull()
    const { data, error: readError } = await userClient
      .from('hackathon_memberships')
      .select('id')
      .eq('user_id', userId)
      .eq('hackathon_id', joinable!.id)
      .maybeSingle()
    expect(readError).toBeNull()
    return (data as { id: string } | null)!.id
  }

  async function transcript(userClient: SupabaseClient, interviewId: string): Promise<Message[]> {
    const { data, error } = await userClient
      .from('interview_messages')
      .select('*')
      .eq('interview_id', interviewId)
      .order('sequence_number', { ascending: true })
    expect(error).toBeNull()
    return (data as Message[] | null) ?? []
  }

  async function pendingQuestion(userClient: SupabaseClient, interviewId: string): Promise<Message> {
    const messages = await transcript(userClient, interviewId)
    const pending = messages[messages.length - 1]
    expect(pending?.role).toBe('question')
    return pending
  }

  async function answerPending(userClient: SupabaseClient, interviewId: string, text: string) {
    const pending = await pendingQuestion(userClient, interviewId)
    const { error } = await rpc<null>(userClient, 'interview_append_answer', {
      p_interview_id: interviewId,
      p_question_message_id: pending.id,
      p_content: text,
    })
    expect(error).toBeNull()
    return pending
  }

  async function appendCore(userClient: SupabaseClient, interviewId: string, coreIndex: number) {
    const { error } = await rpc<null>(userClient, 'interview_append_question', {
      p_interview_id: interviewId,
      p_core_index: coreIndex,
      p_follow_up_index: 0,
      p_content: `Core question ${coreIndex + 1}`,
    })
    expect(error).toBeNull()
  }

  async function appendFollowUp(userClient: SupabaseClient, interviewId: string, followUpIndex: number) {
    const { error } = await rpc<null>(userClient, 'interview_append_question', {
      p_interview_id: interviewId,
      p_core_index: 0,
      p_follow_up_index: followUpIndex,
      p_content: `Follow-up ${followUpIndex}`,
    })
    return error
  }

  /** Completes a six-core interview without follow-ups and returns the interview id. */
  async function completeSixCores(userClient: SupabaseClient, membershipId: string): Promise<string> {
    const { data: started, error: startError } = await rpc<string>(userClient, 'interview_start', {
      p_membership_id: membershipId,
      p_first_question: 'Core question 1',
    })
    expect(startError).toBeNull()
    const interviewId = started as string
    for (let core = 0; core < 6; core++) {
      await answerPending(userClient, interviewId, `Answer ${core + 1}`)
      if (core < 5) await appendCore(userClient, interviewId, core + 1)
    }
    const { error: completeError } = await rpc<null>(userClient, 'interview_complete', {
      p_interview_id: interviewId,
    })
    expect(completeError).toBeNull()
    return interviewId
  }

  async function claim(userClient: SupabaseClient, interviewId: string): Promise<{ claim_status: string; claim_token: string | null }> {
    const { data, error } = await rpc<ExtractionClaimRow[]>(userClient, 'extraction_claim', {
      p_interview_id: interviewId,
    })
    expect(error).toBeNull()
    const rows = data ?? []
    expect(rows).toHaveLength(1)
    return { claim_status: rows[0].claim_status, claim_token: rows[0].claim_token }
  }

  flowTest('runs the interview flow: start, duplicate start, follow-up cap, completion', async () => {
    const { client: userClient, userId } = await newUser('1')
    const membershipId = await joinListing(userClient, userId)

    // Start creates the interview and its first question atomically.
    const { data: first, error: startError } = await rpc<string>(userClient, 'interview_start', {
      p_membership_id: membershipId,
      p_first_question: 'What do you do, and what are your strongest skills?',
    })
    expect(startError).toBeNull()
    const interviewId = first as string
    expect((await transcript(userClient, interviewId)).map((m) => m.role)).toEqual(['question'])

    // A duplicate start is idempotent and does not add a second question.
    const { data: again } = await rpc<string>(userClient, 'interview_start', {
      p_membership_id: membershipId,
      p_first_question: 'What do you do, and what are your strongest skills?',
    })
    expect(again).toBe(interviewId)
    expect(await transcript(userClient, interviewId)).toHaveLength(1)

    // Two follow-ups are allowed on core 0; a third is refused with the
    // function's validation error 22023. (Requires migration 0007: before it
    // is applied, the same request is refused by the table's check constraint
    // with 23514 instead.)
    await answerPending(userClient, interviewId, 'I build interfaces.')
    expect(await appendFollowUp(userClient, interviewId, 1)).toBeNull()
    await answerPending(userClient, interviewId, 'Mostly React.')
    expect(await appendFollowUp(userClient, interviewId, 2)).toBeNull()
    await answerPending(userClient, interviewId, 'Some TypeScript too.')
    expect((await appendFollowUp(userClient, interviewId, 3))!.code).toBe('22023')

    // After the cap, the next core question is the only legal move.
    await appendCore(userClient, interviewId, 1)

    // Answering an already-answered (stale) question is refused.
    const stale = await transcript(userClient, interviewId)
    const answeredQuestion = stale.find((m) => m.role === 'question' && m.follow_up_index === 2)!
    const { error: duplicateError } = await rpc<null>(userClient, 'interview_append_answer', {
      p_interview_id: interviewId,
      p_question_message_id: answeredQuestion.id,
      p_content: 'duplicate answer',
    })
    expect(duplicateError!.code).toBe('22023')

    // Completion requires all six core questions to be answered.
    for (let core = 1; core < 5; core++) {
      await answerPending(userClient, interviewId, `Answer ${core + 1}`)
      await appendCore(userClient, interviewId, core + 1)
    }
    const { error: earlyError } = await rpc<null>(userClient, 'interview_complete', {
      p_interview_id: interviewId,
    })
    expect(earlyError!.code).toBe('22023')

    // No seventh core question exists; completing succeeds after core 6.
    const { error: seventhError } = await rpc<null>(userClient, 'interview_append_question', {
      p_interview_id: interviewId,
      p_core_index: 6,
      p_follow_up_index: 0,
      p_content: 'seventh',
    })
    expect(seventhError!.code).toBe('22023')
    await answerPending(userClient, interviewId, 'Answer 6')
    const { error: completeError } = await rpc<null>(userClient, 'interview_complete', {
      p_interview_id: interviewId,
    })
    expect(completeError).toBeNull()

    const { data: row } = await userClient
      .from('interviews')
      .select('status, completed_at, current_core_index')
      .eq('id', interviewId)
      .maybeSingle()
    expect((row as { status: string } | null)!.status).toBe('completed')
  }, 120_000)

  flowTest('runs the profile lifecycle: blank draft, edit, confirm, reopen, reconfirm', async () => {
    const { client: userClient, userId } = await newUser('2')
    const membershipId = await joinListing(userClient, userId)
    const interviewId = await completeSixCores(userClient, membershipId)

    // A blank draft is stored; it cannot be confirmed yet.
    const { data: draftId, error: draftError } = await rpc<string>(userClient, 'profile_upsert_draft', {
      p_membership_id: membershipId,
      p_interview_id: interviewId,
      ...EMPTY_FIELDS,
    })
    expect(draftError).toBeNull()
    const { error: blankConfirmError } = await rpc<null>(userClient, 'profile_confirm', {
      p_profile_id: draftId as string,
    })
    expect(blankConfirmError!.code).toBe('22023')

    // An over-10-item list is rejected by the table's own check constraint
    // (23514) before the function's validator runs.
    const { error: tooManyError } = await rpc<null>(userClient, 'profile_edit', {
      p_profile_id: draftId as string,
      ...EMPTY_FIELDS,
      p_skills: Array.from({ length: 11 }, (_, i) => `skill ${i}`),
    })
    expect(tooManyError!.code).toBe('23514')

    // An over-long item is rejected by the function's validator (22023).
    const { error: longItemError } = await rpc<null>(userClient, 'profile_edit', {
      p_profile_id: draftId as string,
      ...EMPTY_FIELDS,
      p_skills: ['x'.repeat(81)],
    })
    expect(longItemError!.code).toBe('22023')

    // A one-field edit is enough to confirm.
    const { error: editError } = await rpc<null>(userClient, 'profile_edit', {
      p_profile_id: draftId as string,
      ...ONE_FIELD,
    })
    expect(editError).toBeNull()
    const { error: confirmError } = await rpc<null>(userClient, 'profile_confirm', {
      p_profile_id: draftId as string,
    })
    expect(confirmError).toBeNull()
    const { data: confirmed } = await userClient
      .from('participant_profiles')
      .select('status, confirmed_at')
      .eq('id', draftId as string)
      .maybeSingle()
    expect((confirmed as { status: string; confirmed_at: string } | null)!.status).toBe('confirmed')
    expect((confirmed as { confirmed_at: string } | null)!.confirmed_at).toBeTruthy()

    // Editing a confirmed profile reopens it as a draft.
    const { error: reopenError } = await rpc<null>(userClient, 'profile_edit', {
      p_profile_id: draftId as string,
      ...ONE_FIELD,
      p_hackathon_goal: 'Ship something real.',
    })
    expect(reopenError).toBeNull()
    const { data: reopened } = await userClient
      .from('participant_profiles')
      .select('status, confirmed_at')
      .eq('id', draftId as string)
      .maybeSingle()
    expect((reopened as { status: string; confirmed_at: string | null } | null)!.status).toBe('draft')
    expect((reopened as { confirmed_at: string | null } | null)!.confirmed_at).toBeNull()

    // It can be confirmed again.
    const { error: reconfirmError } = await rpc<null>(userClient, 'profile_confirm', {
      p_profile_id: draftId as string,
    })
    expect(reconfirmError).toBeNull()
  })

  flowTest('completes an extraction once, even with an empty result', async () => {
    const { client: userClient, userId } = await newUser('3')
    const membershipId = await joinListing(userClient, userId)
    const interviewId = await completeSixCores(userClient, membershipId)

    const first = await claim(userClient, interviewId)
    expect(first.claim_status).toBe('claimed')
    expect(first.claim_token).toBeTruthy()

    // A successful empty extraction completes atomically and is never repeated.
    const { data: profileId, error: completeError } = await rpc<string>(userClient, 'extraction_complete', {
      p_interview_id: interviewId,
      p_claim_token: first.claim_token,
      ...EMPTY_FIELDS,
    })
    expect(completeError).toBeNull()
    expect(profileId).toBeTruthy()

    const second = await claim(userClient, interviewId)
    expect(second.claim_status).toBe('completed')
    expect(second.claim_token).toBeNull()

    const { data: row } = await userClient
      .from('interviews')
      .select('extraction_completed_at, extraction_attempts')
      .eq('id', interviewId)
      .maybeSingle()
    const typed = row as { extraction_completed_at: string; extraction_attempts: number } | null
    expect(typed!.extraction_completed_at).toBeTruthy()
    expect(typed!.extraction_attempts).toBe(1)
  })

  flowTest(
    'releases failed claims, enforces the cooldown, and blocks stale tokens',
    async () => {
      const { client: userClient, userId } = await newUser('4')
      const membershipId = await joinListing(userClient, userId)
      const interviewId = await completeSixCores(userClient, membershipId)

      // Claim, then a handled failure releases it.
      const first = await claim(userClient, interviewId)
      const { error: failError } = await rpc<null>(userClient, 'extraction_fail', {
        p_interview_id: interviewId,
        p_claim_token: first.claim_token,
      })
      expect(failError).toBeNull()

      // An immediate retry hits the database cooldown.
      const cooldown = await claim(userClient, interviewId)
      expect(cooldown.claim_status).toBe('cooldown')

      // After the cooldown, a new claim with a new token is issued.
      await sleep(31_000)
      const second = await claim(userClient, interviewId)
      expect(second.claim_status).toBe('claimed')
      expect(second.claim_token).toBeTruthy()
      expect(second.claim_token).not.toBe(first.claim_token)

      // A stale token cannot release the newer claim...
      const { error: staleFailError } = await rpc<null>(userClient, 'extraction_fail', {
        p_interview_id: interviewId,
        p_claim_token: first.claim_token,
      })
      expect(staleFailError!.code).toBe('22023')
      // ...which is proven by the claim still being in progress.
      const held = await claim(userClient, interviewId)
      expect(held.claim_status).toBe('in_progress')

      // ...and a stale token cannot complete the newer claim either.
      const { error: staleCompleteError } = await rpc<string>(userClient, 'extraction_complete', {
        p_interview_id: interviewId,
        p_claim_token: first.claim_token,
        ...EMPTY_FIELDS,
      })
      expect(staleCompleteError!.code).toBe('22023')

      // The current owner completes normally.
      const { error: completeError } = await rpc<string>(userClient, 'extraction_complete', {
        p_interview_id: interviewId,
        p_claim_token: second.claim_token,
        ...EMPTY_FIELDS,
      })
      expect(completeError).toBeNull()
    },
    70_000,
  )

  flowTest('awards a concurrent claim to exactly one request', async () => {
    const { client: userClient, userId } = await newUser('5')
    const membershipId = await joinListing(userClient, userId)
    const interviewId = await completeSixCores(userClient, membershipId)

    const [a, b] = await Promise.all([
      claim(userClient, interviewId),
      claim(userClient, interviewId),
    ])
    // The loser waits on the interview row lock and then sees the winner's
    // live claim, so it is told the extraction is already in progress.
    const statuses = [a.claim_status, b.claim_status].sort()
    expect(statuses).toEqual(['claimed', 'in_progress'])
    const winner = a.claim_status === 'claimed' ? a : b
    expect(winner.claim_token).toBeTruthy()

    // The winner can complete; the loser never held a claim.
    const { error } = await rpc<string>(userClient, 'extraction_complete', {
      p_interview_id: interviewId,
      p_claim_token: winner.claim_token,
      ...EMPTY_FIELDS,
    })
    expect(error).toBeNull()
  })

  flowTest(
    'treats an abandoned claim as expired after the TTL',
    async () => {
      const { client: userClient, userId } = await newUser('6')
      const membershipId = await joinListing(userClient, userId)
      const interviewId = await completeSixCores(userClient, membershipId)

      const first = await claim(userClient, interviewId)
      expect(first.claim_status).toBe('claimed')

      // Wait past the 90 second claim TTL (a crashed request's claim expires).
      await sleep(91_000)

      // The old token can no longer complete: its claim has expired.
      const { error: expiredError } = await rpc<string>(userClient, 'extraction_complete', {
        p_interview_id: interviewId,
        p_claim_token: first.claim_token,
        ...EMPTY_FIELDS,
      })
      expect(expiredError!.code).toBe('22023')

      // The claim can be taken again (the 30 second cooldown has long passed).
      const second = await claim(userClient, interviewId)
      expect(second.claim_status).toBe('claimed')
      expect(second.claim_token).not.toBe(first.claim_token)

      const { error: completeError } = await rpc<string>(userClient, 'extraction_complete', {
        p_interview_id: interviewId,
        p_claim_token: second.claim_token,
        ...ONE_FIELD,
      })
      expect(completeError).toBeNull()
    },
    150_000,
  )
})
