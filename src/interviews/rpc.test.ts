import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MatchyoSupabaseClient } from '../lib/supabase'
import {
  appendAnswer,
  appendQuestion,
  claimExtraction,
  completeExtraction,
  completeInterview,
  confirmProfile,
  editProfile,
  failExtraction,
  participantProfileStatus,
  startInterview,
  upsertProfileDraft,
} from './rpc'

/**
 * Unit tests for the rpc plumbing: each wrapper must call the right database
 * function with exactly the right parameter names (PostgREST matches them by
 * name) and pass errors through as codes. The functions' own logic (ownership,
 * state machine, validation) is covered by the integration suite against the
 * live database once migration 0005 is applied.
 */

const rpc = vi.fn()

function makeClient(): MatchyoSupabaseClient {
  return { rpc } as unknown as MatchyoSupabaseClient
}

const draft = {
  membership_id: 'm1',
  interview_id: 'i1',
  skills: ['TypeScript'],
  project_interests: ['dev tools'],
  experience_summary: 'Two years of building.',
  preferred_roles: ['frontend'],
  hackathon_goal: 'Ship Matchyo.',
  teammate_preferences: 'Direct communicators.',
}

const editFields = {
  skills: ['TypeScript', 'React'],
  project_interests: ['dev tools'],
  experience_summary: 'Three years of building.',
  preferred_roles: ['full-stack'],
  hackathon_goal: 'Ship Matchyo.',
  teammate_preferences: 'Direct communicators.',
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('interview rpc layer', () => {
  it('starts an interview with the membership id and first question', async () => {
    rpc.mockResolvedValue({ data: 'i1', error: null })
    await expect(startInterview(makeClient(), 'm1', 'What do you do?')).resolves.toEqual({
      ok: true,
      data: 'i1',
    })
    expect(rpc).toHaveBeenCalledWith('interview_start', {
      p_membership_id: 'm1',
      p_first_question: 'What do you do?',
    })
  })

  it('appends an answer to the pending question', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await expect(
      appendAnswer(makeClient(), 'i1', 'q1', 'I build interfaces.'),
    ).resolves.toEqual({ ok: true, data: null })
    expect(rpc).toHaveBeenCalledWith('interview_append_answer', {
      p_interview_id: 'i1',
      p_question_message_id: 'q1',
      p_content: 'I build interfaces.',
    })
  })

  it('appends the next question with its sequence indices', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await expect(
      appendQuestion(makeClient(), 'i1', 2, 1, 'Which part of that?'),
    ).resolves.toEqual({ ok: true, data: null })
    expect(rpc).toHaveBeenCalledWith('interview_append_question', {
      p_interview_id: 'i1',
      p_core_index: 2,
      p_follow_up_index: 1,
      p_content: 'Which part of that?',
    })
  })

  it('completes an interview', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await expect(completeInterview(makeClient(), 'i1')).resolves.toEqual({ ok: true, data: null })
    expect(rpc).toHaveBeenCalledWith('interview_complete', { p_interview_id: 'i1' })
  })

  it('upserts an extracted profile draft', async () => {
    rpc.mockResolvedValue({ data: 'p1', error: null })
    await expect(upsertProfileDraft(makeClient(), draft)).resolves.toEqual({
      ok: true,
      data: 'p1',
    })
    expect(rpc).toHaveBeenCalledWith('profile_upsert_draft', {
      p_membership_id: 'm1',
      p_interview_id: 'i1',
      p_skills: ['TypeScript'],
      p_project_interests: ['dev tools'],
      p_experience_summary: 'Two years of building.',
      p_preferred_roles: ['frontend'],
      p_hackathon_goal: 'Ship Matchyo.',
      p_teammate_preferences: 'Direct communicators.',
    })
  })

  it('applies profile edits with the profile id', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await expect(editProfile(makeClient(), 'p1', editFields)).resolves.toEqual({
      ok: true,
      data: null,
    })
    expect(rpc).toHaveBeenCalledWith('profile_edit', {
      p_profile_id: 'p1',
      p_skills: ['TypeScript', 'React'],
      p_project_interests: ['dev tools'],
      p_experience_summary: 'Three years of building.',
      p_preferred_roles: ['full-stack'],
      p_hackathon_goal: 'Ship Matchyo.',
      p_teammate_preferences: 'Direct communicators.',
    })
  })

  it('confirms a profile', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await expect(confirmProfile(makeClient(), 'p1')).resolves.toEqual({ ok: true, data: null })
    expect(rpc).toHaveBeenCalledWith('profile_confirm', { p_profile_id: 'p1' })
  })

  it('fetches admin status rows, defaulting to all hackathons', async () => {
    const rows = [{ membership_id: 'm1', profile_status: 'confirmed' }]
    rpc.mockResolvedValue({ data: rows, error: null })
    await expect(participantProfileStatus(makeClient())).resolves.toEqual({
      ok: true,
      data: rows,
    })
    expect(rpc).toHaveBeenCalledWith('participant_profile_status', { p_hackathon_id: null })
  })

  it('claims an extraction and returns the status with the claim token', async () => {
    rpc.mockResolvedValue({ data: [{ claim_status: 'claimed', claim_token: 'tok-1' }], error: null })
    await expect(claimExtraction(makeClient(), 'i1')).resolves.toEqual({
      ok: true,
      data: { status: 'claimed', token: 'tok-1' },
    })
    expect(rpc).toHaveBeenCalledWith('extraction_claim', { p_interview_id: 'i1' })
  })

  it('parses a claim verdict without a token (not claimed)', async () => {
    rpc.mockResolvedValue({ data: [{ claim_status: 'cooldown', claim_token: null }], error: null })
    await expect(claimExtraction(makeClient(), 'i1')).resolves.toEqual({
      ok: true,
      data: { status: 'cooldown', token: null },
    })
  })

  it('treats a malformed claim response as a failure', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await expect(claimExtraction(makeClient(), 'i1')).resolves.toMatchObject({ ok: false })
    rpc.mockResolvedValue({ data: [{ claim_status: 'claimed', claim_token: null }], error: null })
    await expect(claimExtraction(makeClient(), 'i1')).resolves.toMatchObject({ ok: false })
    rpc.mockResolvedValue({ data: [{ claim_status: 'nonsense' }], error: null })
    await expect(claimExtraction(makeClient(), 'i1')).resolves.toMatchObject({ ok: false })
  })

  it('completes an extraction with the claim token and profile fields', async () => {
    rpc.mockResolvedValue({ data: 'p1', error: null })
    await expect(completeExtraction(makeClient(), 'i1', 'tok-1', editFields)).resolves.toEqual({
      ok: true,
      data: 'p1',
    })
    expect(rpc).toHaveBeenCalledWith('extraction_complete', {
      p_interview_id: 'i1',
      p_claim_token: 'tok-1',
      p_skills: ['TypeScript', 'React'],
      p_project_interests: ['dev tools'],
      p_experience_summary: 'Three years of building.',
      p_preferred_roles: ['full-stack'],
      p_hackathon_goal: 'Ship Matchyo.',
      p_teammate_preferences: 'Direct communicators.',
    })
  })

  it('releases an extraction claim with the claim token', async () => {
    rpc.mockResolvedValue({ data: null, error: null })
    await expect(failExtraction(makeClient(), 'i1', 'tok-1')).resolves.toEqual({ ok: true, data: null })
    expect(rpc).toHaveBeenCalledWith('extraction_fail', { p_interview_id: 'i1', p_claim_token: 'tok-1' })
  })

  it('passes error codes through', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'denied' } })
    await expect(startInterview(makeClient(), 'm1', 'What?')).resolves.toEqual({
      ok: false,
      code: '42501',
    })
  })

  it('treats a missing error code as null', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: null, message: 'boom' } })
    await expect(confirmProfile(makeClient(), 'p1')).resolves.toEqual({
      ok: false,
      code: null,
    })
  })
})
