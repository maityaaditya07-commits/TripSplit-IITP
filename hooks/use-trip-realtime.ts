"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/config/env";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type RealtimeStatus = "disabled" | "connecting" | "subscribed" | "error";

/**
 * Subscribes to trip-scoped Supabase Realtime changes and refreshes authoritative
 * Server Component data with debouncing so duplicate bursts collapse cleanly.
 */
export function useTripRealtime({
  tripId,
  isAdmin,
  enabled = true,
}: {
  tripId: string;
  isAdmin: boolean;
  enabled?: boolean;
}): RealtimeStatus {
  const router = useRouter();
  const configured = isSupabaseConfigured();
  const [status, setStatus] = React.useState<RealtimeStatus>("connecting");

  React.useEffect(() => {
    if (!enabled || !configured) {
      return;
    }

    let cancelled = false;
    let refreshTimer: number | null = null;
    const supabase = createSupabaseBrowserClient();

    function scheduleAuthoritativeRefresh() {
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      refreshTimer = window.setTimeout(() => {
        if (!cancelled) {
          router.refresh();
        }
      }, 250);
    }

    const channel = supabase.channel(`trip-collab:${tripId}`);

    channel
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "trips",
          filter: `id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "trip_members",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "membership_periods",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "trip_stops",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "trip_legs",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "expenses",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "expense_splits",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "settlements",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "activity_logs",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      );

    if (isAdmin) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "trip_invites",
          filter: `trip_id=eq.${tripId}`,
        },
        scheduleAuthoritativeRefresh
      );
    }

    channel.subscribe((subStatus) => {
      if (cancelled) return;
      if (subStatus === "SUBSCRIBED") {
        setStatus("subscribed");
      } else if (subStatus === "CHANNEL_ERROR" || subStatus === "TIMED_OUT") {
        setStatus("error");
      }
    });

    return () => {
      cancelled = true;
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      void supabase.removeChannel(channel);
    };
  }, [tripId, isAdmin, enabled, configured, router]);

  return enabled && configured ? status : "disabled";
}
