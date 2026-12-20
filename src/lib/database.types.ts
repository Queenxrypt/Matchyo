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

export type InterviewRow = {
  id: string
  membership_id: string
  status: 'in_progress' | 'completed'
  current_core_index: number
  follow_ups_used: number
  started_at: string
  completed_at: string | null
  extraction_completed_at: string | null
  extraction_claimed_at: string | null
  extraction_claim_expires_at: string | null
  extraction_claim_token: string | null
  extraction_attempts: number
  extraction_last_attempt_at: string | null
  updated_at: string
}

export type InterviewMessageRow = {
  id: string
  interview_id: string
  /** Per-interview message order, assigned by the database under the interview row lock. */
  sequence_number: number
  role: 'question' | 'answer'
  core_index: number
  follow_up_index: number
  content: string
  created_at: string
}

export type ParticipantProfileRow = {
  id: string
  membership_id: string
  interview_id: string
  status: 'draft' | 'confirmed'
  skills: string[]
  project_interests: string[]
  experience_summary: string
  preferred_roles: string[]
  hackathon_goal: string
  teammate_preferences: string
  extracted_at: string | null
  edited_at: string | null
  confirmed_at: string | null
  updated_at: string
}

/** Row returned by the admin-only participant_profile_status() function. */
export type ParticipantProfileStatusRow = {
  membership_id: string
  user_id: string
  hackathon_id: string
  interview_status: 'in_progress' | 'completed' | null
  interview_current_core_index: number | null
  interview_follow_ups_used: number | null
  interview_completed_at: string | null
  profile_status: 'draft' | 'confirmed' | null
  profile_extracted_at: string | null
  profile_edited_at: string | null
  profile_confirmed_at: string | null
}

/** Row returned by matching_candidates() (migration 0008): matching fields only, no account data. */
export type MatchingCandidateRow = {
  profile_id: string
  display_name: string | null
  skills: string[]
  project_interests: string[]
  experience_summary: string
  preferred_roles: string[]
  hackathon_goal: string
  teammate_preferences: string
  confirmed_at: string | null
}

/** Row returned by extraction_claim() (migration 0006). */
export type ExtractionClaimRow = {
  claim_status: string
  claim_token: string | null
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
      // Stage 4 tables are written only through the SECURITY DEFINER
      // transition functions below, never through direct table writes.
      interviews: {
        Row: InterviewRow
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: 'interviews_membership_id_fkey'
            columns: ['membership_id']
            isOneToOne: true
            referencedRelation: 'hackathon_memberships'
            referencedColumns: ['id']
          },
        ]
      }
      interview_messages: {
        Row: InterviewMessageRow
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: 'interview_messages_interview_id_fkey'
            columns: ['interview_id']
            isOneToOne: false
            referencedRelation: 'interviews'
            referencedColumns: ['id']
          },
        ]
      }
      participant_profiles: {
        Row: ParticipantProfileRow
        Insert: never
        Update: never
        Relationships: [
          {
            foreignKeyName: 'participant_profiles_membership_id_fkey'
            columns: ['membership_id']
            isOneToOne: true
            referencedRelation: 'hackathon_memberships'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'participant_profiles_interview_id_fkey'
            columns: ['interview_id']
            isOneToOne: false
            referencedRelation: 'interviews'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: { [_ in never]: never }
    Functions: {
      is_admin: { Args: Record<string, never>; Returns: boolean }
      is_hackathon_joinable: { Args: { hackathon_id: string }; Returns: boolean }
      interview_start: {
        Args: { p_membership_id: string; p_first_question: string }
        Returns: string
      }
      interview_append_answer: {
        Args: { p_interview_id: string; p_question_message_id: string; p_content: string }
        Returns: undefined
      }
      interview_append_question: {
        Args: {
          p_interview_id: string
          p_core_index: number
          p_follow_up_index: number
          p_content: string
        }
        Returns: undefined
      }
      interview_complete: {
        Args: { p_interview_id: string }
        Returns: undefined
      }
      profile_upsert_draft: {
        Args: {
          p_membership_id: string
          p_interview_id: string
          p_skills: string[]
          p_project_interests: string[]
          p_experience_summary: string
          p_preferred_roles: string[]
          p_hackathon_goal: string
          p_teammate_preferences: string
        }
        Returns: string
      }
      extraction_claim: {
        Args: { p_interview_id: string }
        Returns: ExtractionClaimRow[]
      }
      extraction_complete: {
        Args: {
          p_interview_id: string
          p_claim_token: string
          p_skills: string[]
          p_project_interests: string[]
          p_experience_summary: string
          p_preferred_roles: string[]
          p_hackathon_goal: string
          p_teammate_preferences: string
        }
        Returns: string
      }
      extraction_fail: {
        Args: { p_interview_id: string; p_claim_token: string }
        Returns: undefined
      }
      profile_edit: {
        Args: {
          p_profile_id: string
          p_skills: string[]
          p_project_interests: string[]
          p_experience_summary: string
          p_preferred_roles: string[]
          p_hackathon_goal: string
          p_teammate_preferences: string
        }
        Returns: undefined
      }
      profile_confirm: {
        Args: { p_profile_id: string }
        Returns: undefined
      }
      participant_profile_status: {
        Args: { p_hackathon_id: string | null }
        Returns: ParticipantProfileStatusRow[]
      }
      matching_candidates: {
        Args: { p_hackathon_id: string }
        Returns: MatchingCandidateRow[]
      }
    }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
