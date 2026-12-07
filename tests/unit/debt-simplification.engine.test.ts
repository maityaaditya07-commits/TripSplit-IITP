import { describe, expect, it } from "vitest";
import {
  DebtSimplificationError,
  simplifyDebts,
  type NetBalanceNode,
} from "@/engines/debt-simplification.engine";

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Stage 06 Debt Simplification Engine", () => {
  it("1: simplifies one debtor and one creditor", () => {
    const res = simplifyDebts([
      { userId: "alex", netMinor: 50000 },
      { userId: "ben", netMinor: -50000 },
    ]);

    expect(res.isFullyReconciled).toBe(true);
    expect(res.transferCount).toBe(1);
    expect(res.totalTransferMinor).toBe(50000);
    expect(res.transfers).toEqual([{ fromUserId: "ben", toUserId: "alex", amountMinor: 50000 }]);
  });

  it("2: simplifies multiple debtors and one creditor", () => {
    const res = simplifyDebts([
      { userId: "alex", netMinor: 80000 },
      { userId: "ben", netMinor: -50000 },
      { userId: "chris", netMinor: -30000 },
    ]);

    expect(res.isFullyReconciled).toBe(true);
    expect(res.transferCount).toBe(2);
    expect(res.totalTransferMinor).toBe(80000);
    expect(res.transfers).toEqual([
      { fromUserId: "ben", toUserId: "alex", amountMinor: 50000 },
      { fromUserId: "chris", toUserId: "alex", amountMinor: 30000 },
    ]);
  });

  it("3: simplifies one debtor and multiple creditors", () => {
    const res = simplifyDebts([
      { userId: "alex", netMinor: 45000 },
      { userId: "chris", netMinor: 35000 },
      { userId: "ben", netMinor: -80000 },
    ]);

    expect(res.isFullyReconciled).toBe(true);
    expect(res.transferCount).toBe(2);
    expect(res.totalTransferMinor).toBe(80000);
    expect(res.transfers).toEqual([
      { fromUserId: "ben", toUserId: "alex", amountMinor: 45000 },
      { fromUserId: "ben", toUserId: "chris", amountMinor: 35000 },
    ]);
  });

  it("4 & 5 & 10 & 11 & 12 & 13 & 14: settles many debtors and many creditors cleanly", () => {
    const nodes: NetBalanceNode[] = [
      { userId: "u1", netMinor: 120000 },
      { userId: "u2", netMinor: 40000 },
      { userId: "u3", netMinor: -70000 },
      { userId: "u4", netMinor: -55000 },
      { userId: "u5", netMinor: -35000 },
    ];
    const res = simplifyDebts(nodes, "INR");

    expect(res.isFullyReconciled).toBe(true);
    expect(res.totalOutstandingDebtMinor).toBe(160000);
    expect(res.totalOutstandingCreditMinor).toBe(160000);
    expect(res.totalTransferMinor).toBe(160000);

    for (const t of res.transfers) {
      expect(t.amountMinor).toBeGreaterThan(0);
      expect(t.fromUserId).not.toBe(t.toUserId);
    }

    const reconstructed = new Map<string, number>();
    for (const n of nodes) reconstructed.set(n.userId, 0);
    for (const t of res.transfers) {
      reconstructed.set(t.fromUserId, (reconstructed.get(t.fromUserId) ?? 0) - t.amountMinor);
      reconstructed.set(t.toUserId, (reconstructed.get(t.toUserId) ?? 0) + t.amountMinor);
    }
    for (const n of nodes) {
      expect(reconstructed.get(n.userId)).toBe(n.netMinor);
    }
  });

  it("6 & 7: handles zero-balance members and all-settled inputs", () => {
    const withZero = simplifyDebts([
      { userId: "a", netMinor: 1000 },
      { userId: "z", netMinor: 0 },
      { userId: "b", netMinor: -1000 },
    ]);
    expect(withZero.transfers).toEqual([{ fromUserId: "b", toUserId: "a", amountMinor: 1000 }]);

    const allZero = simplifyDebts([
      { userId: "a", netMinor: 0 },
      { userId: "b", netMinor: 0 },
    ]);
    expect(allZero.transfers).toEqual([]);
    expect(allZero.transferCount).toBe(0);
    expect(allZero.totalTransferMinor).toBe(0);
    expect(allZero.isFullyReconciled).toBe(true);
  });

  it("8: handles large integer monetary amounts accurately", () => {
    const res = simplifyDebts([
      { userId: "creditor", netMinor: 900_000_000_05 },
      { userId: "debtor-1", netMinor: -600_000_000_02 },
      { userId: "debtor-2", netMinor: -300_000_000_03 },
    ]);

    expect(res.isFullyReconciled).toBe(true);
    expect(res.totalTransferMinor).toBe(900_000_000_05);
  });

  it("9: produces identical deterministic output regardless of input order", () => {
    const sample: NetBalanceNode[] = [
      { userId: "user-c", netMinor: -25000 },
      { userId: "user-a", netMinor: 40000 },
      { userId: "user-d", netMinor: -25000 },
      { userId: "user-b", netMinor: 10000 },
    ];
    const reversed = [...sample].reverse();

    expect(simplifyDebts(sample)).toEqual(simplifyDebts(reversed));
  });

  it("15: throws DebtSimplificationError on non-zero-sum or invalid input", () => {
    expect(() =>
      simplifyDebts([
        { userId: "a", netMinor: 5000 },
        { userId: "b", netMinor: -4999 },
      ])
    ).toThrowError(DebtSimplificationError);

    expect(() =>
      simplifyDebts([
        { userId: "a", netMinor: 100.5 },
        { userId: "b", netMinor: -100.5 },
      ])
    ).toThrowError(/safe integer/i);
  });

  it("property/randomized invariants: satisfies conservation and zero residual across 120 seeded cases", () => {
    const rng = createMulberry32(0x5eed06);

    for (let trial = 0; trial < 120; trial++) {
      const count = 2 + Math.floor(rng() * 10); // 2..11 members
      const rawBalances: number[] = [];
      let runningSum = 0;

      for (let i = 0; i < count - 1; i++) {
        // Range [-500_000, +500_000], with occasional exact zeros
        const v = rng() < 0.15 ? 0 : Math.floor((rng() - 0.5) * 1_000_000);
        rawBalances.push(v);
        runningSum += v;
      }
      rawBalances.push(runningSum === 0 ? 0 : -runningSum);

      const nodes: NetBalanceNode[] = rawBalances.map((netMinor, idx) => ({
        userId: `member-${String(idx).padStart(2, "0")}`,
        netMinor,
      }));

      const totalPositives = nodes
        .filter((n) => n.netMinor > 0)
        .reduce((sum, n) => sum + n.netMinor, 0);

      const result = simplifyDebts(nodes, "INR");

      expect(result.isFullyReconciled).toBe(true);
      expect(result.totalTransferMinor).toBe(totalPositives);
      expect(result.transferCount).toBeLessThanOrEqual(Math.max(0, count - 1));

      const netMap = new Map(nodes.map((n) => [n.userId, n.netMinor]));
      const reconstructed = new Map(nodes.map((n) => [n.userId, 0]));

      for (const t of result.transfers) {
        expect(t.amountMinor).toBeGreaterThan(0);
        expect(t.fromUserId).not.toBe(t.toUserId);
        expect(netMap.get(t.fromUserId)!).toBeLessThan(0);
        expect(netMap.get(t.toUserId)!).toBeGreaterThan(0);

        reconstructed.set(t.fromUserId, (reconstructed.get(t.fromUserId) ?? 0) - t.amountMinor);
        reconstructed.set(t.toUserId, (reconstructed.get(t.toUserId) ?? 0) + t.amountMinor);
      }

      for (const n of nodes) {
        expect(reconstructed.get(n.userId)).toBe(n.netMinor);
      }
    }
  });
});
