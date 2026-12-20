import type {
  AdminRoleRow,
  HackathonInsert,
  HackathonMembershipRow,
  HackathonRow,
  HackathonUpdate,
  Prize,
} from '../lib/database.types'
import type { Interview, ParticipantProfile } from '../interviews/types'

export type { HackathonInsert, HackathonUpdate, Prize }

/** A hackathon listing as read from the database. */
export type Hackathon = HackathonRow

/** A participant's membership of one hackathon. */
export type HackathonMembership = HackathonMembershipRow

/** An admin role row (own row only, readable by its holder). */
export type AdminRole = AdminRoleRow

/** A membership joined with its hackathon, as returned by My Hackathons. */
export type MyHackathon = {
  membership: Pick<HackathonMembership, 'id' | 'hackathon_id' | 'joined_at'>
  hackathon: Hackathon
  /** The member's interview for this membership (null before it starts). */
  interview: Interview | null
  /** The member's extracted/confirmed profile (null before generation). */
  profile: ParticipantProfile | null
}
