import { beforeEach, describe, expect, it, vi } from "vitest";

// Simulate per-request React cache() scoping across distinct requests
let activeRequestCache: Map<object, Map<string, unknown>> | null = null;

function runWithRequestScope<T>(fn: () => Promise<T>): Promise<T> {
  activeRequestCache = new Map();
  return fn().finally(() => {
    activeRequestCache = null;
  });
}

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T): T => {
      const wrapped = ((...args: unknown[]) => {
        if (!activeRequestCache) {
          return fn(...(args as never[]));
        }
        let fnMap = activeRequestCache.get(fn);
        if (!fnMap) {
          fnMap = new Map();
          activeRequestCache.set(fn, fnMap);
        }
        const key = JSON.stringify(args);
        if (fnMap.has(key)) {
          return fnMap.get(key);
        }
        const value = fn(...(args as never[]));
        fnMap.set(key, value);
        return value;
      }) as unknown as T;
      return wrapped;
    },
  };
});

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();
const mockIo = vi.fn(async () => undefined);

vi.mock("next/cache", () => ({
  io: mockIo,
}));

vi.mock("@/lib/config/env", () => ({
  isSupabaseConfigured: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: mockGetUser },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: mockMaybeSingle,
          }),
        }),
      }),
    }),
  }),
}));

describe("Phase 3: Request-Scoped Auth & Membership Deduplication", () => {
  const TRIP_A = "11111111-1111-4111-8111-111111111111";
  const TRIP_B = "22222222-2222-4222-8222-222222222222";

  beforeEach(() => {
    vi.clearAllMocks();
    activeRequestCache = null;
  });

  it("deduplicates getAuthenticatedUser and trip_members lookups within a single server request", async () => {
    const { getAuthenticatedUser, requireTripMembership, requireTripAdmin } =
      await import("@/lib/auth/authorization");

    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: { role: "admin", status: "active" }, error: null });

    await runWithRequestScope(async () => {
      const u1 = await getAuthenticatedUser();
      const u2 = await getAuthenticatedUser();
      const m1 = await requireTripMembership(TRIP_A);
      const m2 = await requireTripMembership(TRIP_A, { requireActive: true });
      const a1 = await requireTripAdmin(TRIP_A);

      expect(u1?.id).toBe("user-1");
      expect(u2?.id).toBe("user-1");
      expect(m1.role).toBe("admin");
      expect(m2.role).toBe("admin");
      expect(a1.role).toBe("admin");
    });

    // Only 1 auth.getUser() and 1 trip_members query executed for all 5 calls
    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(mockMaybeSingle).toHaveBeenCalledTimes(1);
  });

  it("isolates cached auth and membership state completely across separate requests and tripIds", async () => {
    const { getAuthenticatedUser, requireTripMembership } =
      await import("@/lib/auth/authorization");

    // Request 1: User 1 is active admin on TRIP_A
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-1" } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "admin", status: "active" },
      error: null,
    });

    await runWithRequestScope(async () => {
      const ctx = await requireTripMembership(TRIP_A);
      expect(ctx.user.id).toBe("user-1");
      expect(ctx.role).toBe("admin");
    });

    // Request 2: User 2 is unauthenticated or forbidden on TRIP_A / member on TRIP_B
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-2" } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: null });

    await runWithRequestScope(async () => {
      const user = await getAuthenticatedUser();
      expect(user?.id).toBe("user-2");
      await expect(requireTripMembership(TRIP_A)).rejects.toMatchObject({
        code: "FORBIDDEN",
        status: 403,
      });
    });

    // Request 3: Separate tripId TRIP_B triggers its own lookup
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "user-2" } }, error: null });
    mockMaybeSingle.mockResolvedValueOnce({
      data: { role: "member", status: "left" },
      error: null,
    });

    await runWithRequestScope(async () => {
      const readCtx = await requireTripMembership(TRIP_B);
      expect(readCtx.status).toBe("left");
      await expect(requireTripMembership(TRIP_B, { requireActive: true })).rejects.toMatchObject({
        code: "FORBIDDEN",
        status: 403,
      });
    });

    expect(mockGetUser).toHaveBeenCalledTimes(3);
    expect(mockMaybeSingle).toHaveBeenCalledTimes(3);
  });

  it("awaits next/cache io() before supabase.auth.getUser() in Next.js runtime", async () => {
    const { getAuthenticatedUser } = await import("@/lib/auth/authorization");
    const callOrder: string[] = [];

    mockIo.mockImplementationOnce(async () => {
      callOrder.push("io");
    });
    mockGetUser.mockImplementationOnce(async () => {
      callOrder.push("getUser");
      return { data: { user: { id: "user-io" } }, error: null };
    });

    const prevVitest = process.env.VITEST;
    delete process.env.VITEST;
    try {
      const user = await getAuthenticatedUser();
      expect(user?.id).toBe("user-io");
    } finally {
      if (prevVitest !== undefined) {
        process.env.VITEST = prevVitest;
      }
    }

    expect(callOrder).toEqual(["io", "getUser"]);
  });
});
