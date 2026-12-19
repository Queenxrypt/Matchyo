/**
 * Database types for the Matchyo Supabase project.
 * Kept in step by hand with supabase/migrations/*.sql.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Prize = { place: string; reward: string }

export type HackathonRow = {
  id: string
  slug: string
  name: string
  description: string
  organiser: string
  starts_at: string | null
  ends_at: string | null
  registration_deadline: string | null
  submission_deadline: string | null
  prize_pool: string | null
  prizes: Prize[] | null
  tracks: string[]
  required_technologies: string[]
  eligibility: string | null
  official_url: string
  timezone: string | null
  status: 'draft' | 'published'
  membership_closed: boolean
  created_by: string | null
  created_at: string
  updated_at: string
}

export type HackathonInsert = {
  id?: string
  slug: string
  name: string
  description: string
  organiser: string
  starts_at?: string | null
  ends_at?: string | null
  registration_deadline?: string | null
  submission_deadline?: string | null
  prize_pool?: string | null
  prizes?: Prize[] | null
  tracks?: string[]
  required_technologies?: string[]
  eligibility?: string | null
  official_url: string
  timezone?: string | null
  status?: 'draft' | 'published'
  membership_closed?: boolean
  created_by?: string | null
}

export type HackathonUpdate = Partial<HackathonInsert>

export type HackathonMembershipRow = {
  id: string
  hackathon_id: string
  user_id: string
  joined_at: string
}

export type ProfileRow = {
  id: string
  display_name: string | null
  created_at: string
  updated_at: string
}

export type AdminRoleRow = {
  user_id: string
  granted_at: string
}

export type Database = {
  public: {
    Tables: {
      hackathons: {
        Row: HackathonRow
        Insert: HackathonInsert
        Update: HackathonUpdate
        Relationships: []
      }
      hackathon_memberships: {
        Row: HackathonMembershipRow
        Insert: { id?: string; hackathon_id: string; user_id: string; joined_at?: string }
        Update: never
        Relationships: [
          {
            foreignKeyName: 'hackathon_memberships_hackathon_id_fkey'
            columns: ['hackathon_id']
            isOneToOne: false
            referencedRelation: 'hackathons'
            referencedColumns: ['id']
          },
        ]
      }
      profiles: {
        Row: ProfileRow
        Insert: { id: string; display_name?: string | null }
        Update: { display_name?: string | null }
        Relationships: []
      }
      admin_roles: {
        Row: AdminRoleRow
        Insert: { user_id: string; granted_at?: string }
        Update: never
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean }
      is_hackathon_joinable: { Args: { hackathon_id: string }; Returns: boolean }
    }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
