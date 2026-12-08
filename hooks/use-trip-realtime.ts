"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/config/env";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type RealtimeStatus = "disabled" | "connecting" | "subscribed" | "error";

export const DEFAULT_REALTIME_DEBOUNCE_MS = 500;

/**
 * Subscribes to trip-scoped Supabase Realtime changes and refreshes authoritative
 * Server Component data with configurable debouncing so rapid event bursts collapse cleanly.
 */
export function useTripRealtime({
  tripId,
  isAdmin,
  enabled = true,
  refreshDebounceMs = DEFAULT_REALTIME_DEBOUNCE_MS,
}: {
  tripId: string;
  isAdmin: boolean;
  enabled?: boolean;
  refreshDebounceMs?: number;
}): RealtimeStatus {
  const router = useRouter();
  const routerRef = React.useRef(router);
  React.useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const configured = isSupabaseConfigured();
  const [status, setStatus] = React.useState<RealtimeStatus>("connecting");

  React.useEffect(() => {
    if (!enabled || !configured) {
      return;
    }

    let cancelled = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const debounceMs = Math.max(50, refreshDebounceMs);
    const supabase = createSupabaseBrowserClient();

    function scheduleAuthoritativeRefresh() {
      if (cancelled) return;
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
      }
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (!cancelled) {
          routerRef.current.refresh();
        }
      }, debounceMs);
    }

    let activeChannel: ReturnType<typeof supabase.channel> | null = null;

    function attachAndSubscribe() {
      if (cancelled) return;
      const channelId = `${tripId}:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const channel = supabase.channel(`trip-collab:${channelId}`);
      activeChannel = channel;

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
        } else if (subStatus === "CLOSED") {
          setStatus("connecting");
        }
      });
    }

    let authSubscription: { unsubscribe: () => void } | null = null;

    if (
      typeof supabase.auth?.getSession === "function" &&
      typeof supabase.realtime?.setAuth === "function"
    ) {
      if (typeof supabase.auth.onAuthStateChange === "function") {
        const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
          if (cancelled) return;
          if ((event === "TOKEN_REFRESHED" || event === "SIGNED_IN") && nextSession?.access_token) {
            void supabase.realtime.setAuth(nextSession.access_token);
          }
        });
        authSubscription = data.subscription;
      }

      void (async () => {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (cancelled) return;
        if (session?.access_token) {
          await supabase.realtime.setAuth(session.access_token);
        }
        attachAndSubscribe();
      })();
    } else {
      attachAndSubscribe();
    }

    return () => {
      cancelled = true;
      authSubscription?.unsubscribe();
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      if (activeChannel) {
        void supabase.removeChannel(activeChannel);
      }
    };
  }, [tripId, isAdmin, enabled, configured, refreshDebounceMs]);

  return enabled && configured ? status : "disabled";
}
