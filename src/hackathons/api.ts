import { getSupabase } from '../lib/supabase'
import type { Interview, ParticipantProfile } from '../interviews/types'
import { hackathonErrorMessage } from './errors'
import type { Hackathon, HackathonInsert, HackathonMembership, HackathonUpdate, MyHackathon } from './types'

/**
 * Data access for hackathon listings and memberships.
 * All access goes through the browser client and is limited by Row Level
 * Security: published listings are public, drafts and writes are admin-only,
 * and membership rows belong to their owner.
 */

export type MutationResult = { ok: true } | { ok: false; message: string }

/** Throws on failure; callers show an error state. */
export async function listPublishedHackathons(): Promise<Hackathon[]> {
  const { data, error } = await getSupabase()
    .from('hackathons')
    .select('*')
    .eq('status', 'published')
    .order('starts_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function getHackathonBySlug(slug: string): Promise<Hackathon | null> {
  const { data, error } = await getSupabase()
    .from('hackathons')
    .select('*')
    .eq('slug', slug)
    .maybeSingle()
  if (error) throw error
  return data ?? null
}

/** The current user's membership of one hackathon, or null. Requires a session. */
export async function getMyMembership(
  hackathonId: string,
  userId: string,
): Promise<HackathonMembership | null> {
  const { data, error } = await getSupabase()
    .from('hackathon_memberships')
    .select('*')
    .eq('hackathon_id', hackathonId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data ?? null
}

/** All hackathons the current user has joined, with their interview/profile state. Requires a session. */
export async function listMyHackathons(userId: string): Promise<MyHackathon[]> {
  const { data, error } = await getSupabase()
    .from('hackathon_memberships')
    // Embedded one-to-one reads (unique membership_id) run under RLS: the
    // caller only ever sees their own interview and profile.
    .select('id, hackathon_id, joined_at, hackathons(*), interviews(*), participant_profiles(*)')
    .eq('user_id', userId)
    .order('joined_at', { ascending: false })
  if (error) throw error
  return (data ?? [])
    .filter((row): row is {
      id: string
      hackathon_id: string
      joined_at: string
      hackathons: Hackathon
      interviews: Interview | null
      participant_profiles: ParticipantProfile | null
    } => Boolean(row.hackathons))
    .map((row) => ({
      membership: { id: row.id, hackathon_id: row.hackathon_id, joined_at: row.joined_at },
      hackathon: row.hackathons,
      interview: row.interviews ?? null,
      profile: row.participant_profiles ?? null,
    }))
}

export async function joinHackathon(
  hackathonId: string,
  userId: string,
): Promise<MutationResult & { membership?: HackathonMembership }> {
  const { data, error } = await getSupabase()
    .from('hackathon_memberships')
    .insert({ hackathon_id: hackathonId, user_id: userId })
    .select()
    .single()
  if (error) return { ok: false, message: hackathonErrorMessage(error) }
  return { ok: true, membership: data }
}

/* ------------------------------------------------------------------ admin */

/** Every listing, drafts included. RLS limits this to admins. */
export async function listAllHackathons(): Promise<Hackathon[]> {
  const { data, error } = await getSupabase()
    .from('hackathons')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data ?? []
}

export async function getHackathonById(id: string): Promise<Hackathon | null> {
  const { data, error } = await getSupabase().from('hackathons').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data ?? null
}

export async function createHackathon(
  insert: HackathonInsert,
  adminUserId: string,
): Promise<MutationResult> {
  const { error } = await getSupabase()
    .from('hackathons')
    .insert({ ...insert, created_by: adminUserId })
  if (error) return { ok: false, message: hackathonErrorMessage(error, 'admin') }
  return { ok: true }
}

export async function updateHackathon(id: string, update: HackathonUpdate): Promise<MutationResult> {
  // Selecting the affected id makes a zero-row update (filtered out by RLS, or
  // the row is gone) detectable instead of silently reporting success.
  const { data, error } = await getSupabase()
    .from('hackathons')
    .update(update)
    .eq('id', id)
    .select('id')
    .maybeSingle()
  if (error) return { ok: false, message: hackathonErrorMessage(error, 'admin') }
  if (!data) {
    return {
      ok: false,
      message: 'This hackathon couldn’t be updated. It may have been removed, or your access has changed.',
    }
  }
  return { ok: true }
}

export async function setHackathonPublished(
  id: string,
  published: boolean,
): Promise<MutationResult> {
  return updateHackathon(id, { status: published ? 'published' : 'draft' })
}

/** True when the current session belongs to a Matchyo administrator. */
export async function fetchIsAdmin(userId: string): Promise<boolean> {
  const { data, error } = await getSupabase()
    .from('admin_roles')
    .select('user_id')
    .eq('user_id', userId)
    .limit(1)
  if (error) return false
  return (data?.length ?? 0) > 0
}
