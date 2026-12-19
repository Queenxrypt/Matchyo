import type {
  AdminRoleRow,
  HackathonInsert,
  HackathonMembershipRow,
  HackathonRow,
  HackathonUpdate,
  Prize,
} from '../lib/database.types'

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
}
