import { describe, expect, it, vi } from "vitest";
import { MemoryRateLimiter, OTP_SEND_LIMIT } from "@/lib/security/rate-limit";

describe("Phase 7: Bounded MemoryRateLimiter Scalability", () => {
  it("evicts expired entries and enforces maxEntries capacity without unbounded growth", () => {
    const limiter = new MemoryRateLimiter({ maxEntries: 10 });
    const cfg = { windowMs: 10_000, maxRequests: 3 };

    // Fill 10 keys at t=0 (expire at t=10_000)
    for (let i = 0; i < 10; i++) {
      expect(limiter.check(`user:${i}`, cfg, 0).allowed).toBe(true);
    }
    expect(limiter.size).toBe(10);

    // At t=20_000, inserting a new key prunes all 10 expired keys first
    expect(limiter.check("user:new", cfg, 20_000).allowed).toBe(true);
    expect(limiter.size).toBe(1);

    // If all keys are active (not expired), oldest LRU entries are evicted to stay <= maxEntries
    for (let i = 0; i < 25; i++) {
      limiter.check(`active:${i}`, cfg, 20_500);
    }
    expect(limiter.size).toBeLessThanOrEqual(10);
  });

  it("preserves cooldown and sliding window semantics", () => {
    const limiter = new MemoryRateLimiter();
    expect(limiter.check("phone:+911234567890", OTP_SEND_LIMIT, 1_000).allowed).toBe(true);
    // Within 60s cooldown
    const blocked = limiter.check("phone:+911234567890", OTP_SEND_LIMIT, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(51);

    limiter.reset("phone:+911234567890");
    expect(limiter.check("phone:+911234567890", OTP_SEND_LIMIT, 10_000).allowed).toBe(true);
  });
});

describe("Phase 6: useTripRealtime Debounce, Reconnect & Cleanup", () => {
  it("coalesces rapid event bursts into one refresh after 500ms and cleans up on unmount", async () => {
    vi.useFakeTimers();
    const refreshSpy = vi.fn();
    const removeChannelSpy = vi.fn();
    const state: {
      onEvent: (() => void) | null;
      onStatus: ((status: string) => void) | null;
    } = {
      onEvent: null,
      onStatus: null,
    };

    const fakeChannel = {
      on: vi.fn((_type: string, _filter: unknown, cb: () => void) => {
        state.onEvent = cb;
        return fakeChannel;
      }),
      subscribe: vi.fn((cb: (status: string) => void) => {
        state.onStatus = cb;
        cb("SUBSCRIBED");
        return fakeChannel;
      }),
    };

    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: refreshSpy }),
    }));
    vi.doMock("@/lib/config/env", () => ({
      isSupabaseConfigured: () => true,
    }));
    vi.doMock("@/lib/supabase/client", () => ({
      createSupabaseBrowserClient: () => ({
        channel: () => fakeChannel,
        removeChannel: removeChannelSpy,
      }),
    }));

    // Exercise effect callback directly via React's mocked hooks
    const cleanups: Array<() => void> = [];
    const setStatusSpy = vi.fn();
    vi.doMock("react", async () => {
      const actual = await vi.importActual<typeof import("react")>("react");
      return {
        ...actual,
        useRef: <T>(val: T) => ({ current: val }),
        useState: <T>(init: T) => [init, setStatusSpy],
        useEffect: (effect: () => void | (() => void)) => {
          const cleanup = effect();
          if (typeof cleanup === "function") cleanups.push(cleanup);
        },
      };
    });

    const { useTripRealtime } = await import("@/hooks/use-trip-realtime");
    useTripRealtime({ tripId: "trip-1", isAdmin: true });

    expect(fakeChannel.on).toHaveBeenCalledTimes(10); // All 10 tables when isAdmin=true
    expect(setStatusSpy).toHaveBeenCalledWith("subscribed");

    // Simulate reconnect status sequence
    state.onStatus?.("CHANNEL_ERROR");
    expect(setStatusSpy).toHaveBeenCalledWith("error");
    state.onStatus?.("CLOSED");
    expect(setStatusSpy).toHaveBeenCalledWith("connecting");
    state.onStatus?.("SUBSCRIBED");
    expect(setStatusSpy).toHaveBeenCalledWith("subscribed");

    // Fire 10 rapid events within 200ms -> should coalesce to 1 refresh at 500ms
    for (let i = 0; i < 10; i++) {
      state.onEvent?.();
      vi.advanceTimersByTime(20);
    }
    expect(refreshSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(refreshSpy).toHaveBeenCalledTimes(1);

    // Fire another event then unmount immediately -> timer cancelled, channel removed
    state.onEvent?.();
    for (const c of cleanups) c();
    vi.advanceTimersByTime(1000);
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(removeChannelSpy).toHaveBeenCalledWith(fakeChannel);

    vi.useRealTimers();
    vi.resetModules();
  });

  it("hydrates session JWT, syncs TOKEN_REFRESHED/SIGNED_IN without duplicating channels, and unsubscribes on unmount", async () => {
    const setAuthSpy = vi.fn(async () => undefined);
    const channelSpy = vi.fn();
    const removeChannelSpy = vi.fn();
    const unsubscribeSpy = vi.fn();
    const authState: {
      listener: ((event: string, session: { access_token: string } | null) => void) | null;
    } = { listener: null };

    const fakeChannel = {
      on: vi.fn(() => fakeChannel),
      subscribe: vi.fn((cb: (status: string) => void) => {
        cb("SUBSCRIBED");
        return fakeChannel;
      }),
    };
    channelSpy.mockImplementation(() => fakeChannel);

    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ refresh: vi.fn() }),
    }));
    vi.doMock("@/lib/config/env", () => ({
      isSupabaseConfigured: () => true,
    }));
    vi.doMock("@/lib/supabase/client", () => ({
      createSupabaseBrowserClient: () => ({
        auth: {
          getSession: async () => ({ data: { session: { access_token: "jwt-initial" } } }),
          onAuthStateChange: (
            cb: (event: string, session: { access_token: string } | null) => void
          ) => {
            authState.listener = cb;
            return { data: { subscription: { unsubscribe: unsubscribeSpy } } };
          },
        },
        realtime: { setAuth: setAuthSpy },
        channel: channelSpy,
        removeChannel: removeChannelSpy,
      }),
    }));

    const cleanups: Array<() => void> = [];
    vi.doMock("react", async () => {
      const actual = await vi.importActual<typeof import("react")>("react");
      return {
        ...actual,
        useRef: <T>(val: T) => ({ current: val }),
        useState: <T>(init: T) => [init, vi.fn()],
        useEffect: (effect: () => void | (() => void)) => {
          const cleanup = effect();
          if (typeof cleanup === "function") cleanups.push(cleanup);
        },
      };
    });

    const { useTripRealtime } = await import("@/hooks/use-trip-realtime");
    useTripRealtime({ tripId: "trip-auth", isAdmin: false });

    // Wait for async getSession() + setAuth() + attachAndSubscribe()
    await Promise.resolve();
    await Promise.resolve();

    expect(setAuthSpy).toHaveBeenCalledWith("jwt-initial");
    expect(channelSpy).toHaveBeenCalledTimes(1);

    // Trigger TOKEN_REFRESHED and SIGNED_IN -> updates Realtime JWT without new channel
    authState.listener?.("TOKEN_REFRESHED", { access_token: "jwt-refreshed" });
    authState.listener?.("SIGNED_IN", { access_token: "jwt-signed-in" });
    expect(setAuthSpy).toHaveBeenCalledWith("jwt-refreshed");
    expect(setAuthSpy).toHaveBeenCalledWith("jwt-signed-in");
    expect(channelSpy).toHaveBeenCalledTimes(1);

    for (const c of cleanups) c();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    expect(removeChannelSpy).toHaveBeenCalledWith(fakeChannel);

    vi.resetModules();
  });
});
