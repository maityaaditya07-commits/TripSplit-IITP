export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          avatar_url: string | null;
          phone: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string;
          avatar_url?: string | null;
          phone?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          avatar_url?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      trips: {
        Row: {
          id: string;
          name: string;
          description: string;
          origin_name: string;
          destination_name: string;
          start_date: string;
          end_date: string;
          base_currency: string;
          status: "upcoming" | "active" | "completed" | "archived";
          created_by: string;
          closed_at: string | null;
          itinerary_version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string;
          origin_name: string;
          destination_name: string;
          start_date: string;
          end_date: string;
          base_currency?: string;
          status?: "upcoming" | "active" | "completed" | "archived";
          created_by: string;
          closed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          description?: string;
          origin_name?: string;
          destination_name?: string;
          start_date?: string;
          end_date?: string;
          base_currency?: string;
          status?: "upcoming" | "active" | "completed" | "archived";
          closed_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      trip_members: {
        Row: {
          id: string;
          trip_id: string;
          user_id: string;
          role: "admin" | "member";
          status: "active" | "left";
          joined_at: string;
          left_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          user_id: string;
          role?: "admin" | "member";
          status?: "active" | "left";
          joined_at?: string;
          left_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          role?: "admin" | "member";
          status?: "active" | "left";
          joined_at?: string;
          left_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      membership_periods: {
        Row: {
          id: string;
          trip_id: string;
          user_id: string;
          trip_member_id: string;
          joined_at: string;
          left_at: string | null;
          added_by: string | null;
          leave_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          user_id: string;
          trip_member_id: string;
          joined_at?: string;
          left_at?: string | null;
          added_by?: string | null;
          leave_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          joined_at?: string;
          left_at?: string | null;
          leave_reason?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      trip_invites: {
        Row: {
          id: string;
          trip_id: string;
          invited_by: string;
          invite_email: string | null;
          invite_token_hash: string;
          status: "pending" | "accepted" | "revoked" | "expired";
          expires_at: string;
          accepted_by: string | null;
          accepted_at: string | null;
          revoked_by: string | null;
          revoked_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          invited_by: string;
          invite_email?: string | null;
          invite_token_hash: string;
          status?: "pending" | "accepted" | "revoked" | "expired";
          expires_at: string;
          accepted_by?: string | null;
          accepted_at?: string | null;
          revoked_by?: string | null;
          revoked_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: "pending" | "accepted" | "revoked" | "expired";
          accepted_by?: string | null;
          accepted_at?: string | null;
          revoked_by?: string | null;
          revoked_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      trip_stops: {
        Row: {
          id: string;
          trip_id: string;
          name: string;
          address: string | null;
          latitude: number | null;
          longitude: number | null;
          sequence_order: number;
          arrival_at: string | null;
          departure_at: string | null;
          stay_duration_minutes: number | null;
          notes: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          name: string;
          address?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          sequence_order: number;
          arrival_at?: string | null;
          departure_at?: string | null;
          stay_duration_minutes?: number | null;
          notes?: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          address?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          sequence_order?: number;
          arrival_at?: string | null;
          departure_at?: string | null;
          stay_duration_minutes?: number | null;
          notes?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      trip_legs: {
        Row: {
          id: string;
          trip_id: string;
          from_stop_id: string;
          to_stop_id: string;
          transport_mode:
            "car" | "taxi" | "bus" | "train" | "flight" | "bike" | "walking" | "ferry" | "other";
          distance_meters: number | null;
          estimated_duration_minutes: number | null;
          departure_at: string | null;
          arrival_at: string | null;
          route_geometry: Json | null;
          notes: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          from_stop_id: string;
          to_stop_id: string;
          transport_mode?:
            "car" | "taxi" | "bus" | "train" | "flight" | "bike" | "walking" | "ferry" | "other";
          distance_meters?: number | null;
          estimated_duration_minutes?: number | null;
          departure_at?: string | null;
          arrival_at?: string | null;
          route_geometry?: Json | null;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          from_stop_id?: string;
          to_stop_id?: string;
          transport_mode?:
            "car" | "taxi" | "bus" | "train" | "flight" | "bike" | "walking" | "ferry" | "other";
          distance_meters?: number | null;
          estimated_duration_minutes?: number | null;
          departure_at?: string | null;
          arrival_at?: string | null;
          route_geometry?: Json | null;
          notes?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      expenses: {
        Row: {
          id: string;
          trip_id: string;
          title: string;
          description: string;
          category:
            | "accommodation"
            | "transport"
            | "food"
            | "activities"
            | "shopping"
            | "fuel"
            | "miscellaneous"
            | "stay"
            | "other";
          amount_minor: number;
          currency: string;
          paid_by: string;
          expense_date: string;
          split_type: "equal" | "exact";
          is_fixed_cost: boolean;
          notes: string;
          version: number;
          status: "active" | "voided";
          eligibility_override_reason: string | null;
          created_by: string;
          voided_by: string | null;
          voided_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          title: string;
          description?: string;
          category:
            | "accommodation"
            | "transport"
            | "food"
            | "activities"
            | "shopping"
            | "fuel"
            | "miscellaneous"
            | "stay"
            | "other";
          amount_minor: number;
          currency?: string;
          paid_by: string;
          expense_date: string;
          split_type?: "equal" | "exact";
          is_fixed_cost?: boolean;
          notes?: string;
          version?: number;
          status?: "active" | "voided";
          eligibility_override_reason?: string | null;
          created_by: string;
          voided_by?: string | null;
          voided_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          description?: string;
          category?:
            | "accommodation"
            | "transport"
            | "food"
            | "activities"
            | "shopping"
            | "fuel"
            | "miscellaneous"
            | "stay"
            | "other";
          amount_minor?: number;
          expense_date?: string;
          notes?: string;
          version?: number;
          status?: "active" | "voided";
          eligibility_override_reason?: string | null;
          voided_by?: string | null;
          voided_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      expense_splits: {
        Row: {
          id: string;
          expense_id: string;
          trip_id: string;
          user_id: string;
          share_minor: number;
          is_admin_override: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          expense_id: string;
          trip_id: string;
          user_id: string;
          share_minor: number;
          is_admin_override?: boolean;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      settlements: {
        Row: {
          id: string;
          trip_id: string;
          from_user_id: string;
          to_user_id: string;
          amount_minor: number;
          currency: string;
          status: "recorded" | "confirmed" | "disputed" | "cancelled";
          recorded_by: string;
          confirmed_by: string | null;
          confirmed_at: string | null;
          disputed_by: string | null;
          disputed_at: string | null;
          dispute_reason: string | null;
          cancelled_by: string | null;
          cancelled_at: string | null;
          settled_at: string | null;
          notes: string;
          version: number;
          idempotency_key: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          from_user_id: string;
          to_user_id: string;
          amount_minor: number;
          currency?: string;
          status?: "recorded" | "confirmed" | "disputed" | "cancelled";
          recorded_by: string;
          confirmed_by?: string | null;
          confirmed_at?: string | null;
          disputed_by?: string | null;
          disputed_at?: string | null;
          dispute_reason?: string | null;
          cancelled_by?: string | null;
          cancelled_at?: string | null;
          settled_at?: string | null;
          notes?: string;
          version?: number;
          idempotency_key?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: "recorded" | "confirmed" | "disputed" | "cancelled";
          confirmed_by?: string | null;
          confirmed_at?: string | null;
          disputed_by?: string | null;
          disputed_at?: string | null;
          dispute_reason?: string | null;
          cancelled_by?: string | null;
          cancelled_at?: string | null;
          settled_at?: string | null;
          notes?: string;
          version?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      activity_logs: {
        Row: {
          id: string;
          trip_id: string;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          trip_id: string;
          actor_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_trip_member: {
        Args: { p_trip_id: string };
        Returns: boolean;
      };
      is_active_trip_member: {
        Args: { p_trip_id: string };
        Returns: boolean;
      };
      is_trip_admin: {
        Args: { p_trip_id: string };
        Returns: boolean;
      };
      is_user_eligible_at: {
        Args: { p_trip_id: string; p_user_id: string; p_at: string };
        Returns: boolean;
      };
      create_trip_with_admin: {
        Args: {
          p_name: string;
          p_description: string;
          p_origin_name: string;
          p_destination_name: string;
          p_start_date: string;
          p_end_date: string;
          p_base_currency?: string;
        };
        Returns: string;
      };
      create_trip_invite: {
        Args: {
          p_trip_id: string;
          p_token_hash: string;
          p_invite_email?: string | null;
          p_expires_at?: string;
        };
        Returns: string;
      };
      accept_trip_invite: {
        Args: { p_token_hash: string };
        Returns: string;
      };
      revoke_trip_invite: {
        Args: { p_invite_id: string };
        Returns: undefined;
      };
      leave_trip: {
        Args: {
          p_trip_id: string;
          p_target_user_id?: string | null;
          p_reason?: string | null;
        };
        Returns: undefined;
      };
      rejoin_trip: {
        Args: {
          p_trip_id: string;
          p_target_user_id?: string | null;
        };
        Returns: undefined;
      };
      set_member_role: {
        Args: {
          p_trip_id: string;
          p_target_user_id: string;
          p_role: "admin" | "member";
        };
        Returns: undefined;
      };
      update_trip_details: {
        Args: {
          p_trip_id: string;
          p_name: string;
          p_description: string;
          p_origin_name: string;
          p_destination_name: string;
          p_start_date: string;
          p_end_date: string;
          p_base_currency: string;
        };
        Returns: undefined;
      };
      transition_trip_status: {
        Args: {
          p_trip_id: string;
          p_next_status: "upcoming" | "active" | "completed" | "archived";
        };
        Returns: undefined;
      };
      get_trip_invite_preview: {
        Args: { p_token_hash: string };
        Returns: Array<{
          invite_status: string;
          trip_id: string | null;
          trip_name: string | null;
          origin_name: string | null;
          destination_name: string | null;
          start_date: string | null;
          end_date: string | null;
          expires_at: string | null;
          requires_email_match: boolean;
        }>;
      };
      get_my_pending_invites: {
        Args: Record<string, never>;
        Returns: Array<{
          invite_id: string;
          trip_id: string;
          trip_name: string;
          origin_name: string;
          destination_name: string;
          start_date: string;
          end_date: string;
          expires_at: string;
          invited_by_name: string;
        }>;
      };
      accept_email_invite: {
        Args: { p_invite_id: string };
        Returns: string;
      };
      insert_trip_stop: {
        Args: {
          p_trip_id: string;
          p_name: string;
          p_address?: string | null;
          p_latitude?: number | null;
          p_longitude?: number | null;
          p_arrival_at?: string | null;
          p_departure_at?: string | null;
          p_stay_duration_minutes?: number | null;
          p_notes?: string;
          p_insert_after_stop_id?: string | null;
          p_insert_at_start?: boolean;
          p_expected_version?: number | null;
        };
        Returns: Array<{ stop_id: string; new_itinerary_version: number }>;
      };
      update_trip_stop: {
        Args: {
          p_trip_id: string;
          p_stop_id: string;
          p_name: string;
          p_address?: string | null;
          p_latitude?: number | null;
          p_longitude?: number | null;
          p_arrival_at?: string | null;
          p_departure_at?: string | null;
          p_stay_duration_minutes?: number | null;
          p_notes?: string;
        };
        Returns: number;
      };
      delete_trip_stop_and_reconcile: {
        Args: {
          p_trip_id: string;
          p_stop_id: string;
          p_expected_version?: number | null;
        };
        Returns: number;
      };
      reorder_trip_stops_atomic: {
        Args: {
          p_trip_id: string;
          p_ordered_stop_ids: string[];
          p_expected_version: number;
        };
        Returns: number;
      };
      update_trip_leg: {
        Args: {
          p_trip_id: string;
          p_leg_id: string;
          p_transport_mode:
            "car" | "taxi" | "bus" | "train" | "flight" | "bike" | "walking" | "ferry" | "other";
          p_departure_at?: string | null;
          p_arrival_at?: string | null;
          p_notes?: string;
          p_distance_meters?: number | null;
          p_estimated_duration_minutes?: number | null;
        };
        Returns: undefined;
      };
      create_expense_with_splits: {
        Args: {
          p_trip_id: string;
          p_title: string;
          p_description?: string;
          p_category?: string;
          p_amount_minor: number;
          p_currency?: string;
          p_paid_by: string;
          p_expense_date: string;
          p_split_type: "equal" | "exact";
          p_is_fixed_cost?: boolean;
          p_notes?: string;
          p_override_reason?: string | null;
          p_splits: Json;
        };
        Returns: string;
      };
      update_expense_with_splits: {
        Args: {
          p_trip_id: string;
          p_expense_id: string;
          p_expected_version: number;
          p_title: string;
          p_description?: string;
          p_category?: string;
          p_amount_minor: number;
          p_paid_by: string;
          p_expense_date: string;
          p_split_type: "equal" | "exact";
          p_is_fixed_cost?: boolean;
          p_notes?: string;
          p_override_reason?: string | null;
          p_splits: Json;
        };
        Returns: number;
      };
      void_expense: {
        Args: {
          p_trip_id: string;
          p_expense_id: string;
          p_expected_version?: number | null;
        };
        Returns: number;
      };
      record_settlement: {
        Args: {
          p_trip_id: string;
          p_to_user_id: string;
          p_amount_minor: number;
          p_currency?: string;
          p_notes?: string;
          p_settled_at?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      confirm_settlement: {
        Args: {
          p_trip_id: string;
          p_settlement_id: string;
          p_expected_version?: number | null;
        };
        Returns: number;
      };
      dispute_settlement: {
        Args: {
          p_trip_id: string;
          p_settlement_id: string;
          p_reason: string;
          p_expected_version?: number | null;
        };
        Returns: number;
      };
      cancel_settlement: {
        Args: {
          p_trip_id: string;
          p_settlement_id: string;
          p_expected_version?: number | null;
        };
        Returns: number;
      };
      transfer_trip_ownership: {
        Args: {
          p_trip_id: string;
          p_new_owner_id: string;
        };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
