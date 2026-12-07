import { describe, expect, it } from "vitest";
import {
  calculateEqualSplit,
  calculateExactSplit,
  calculateExpenseSplit,
  FinancialSplitError,
} from "@/engines/expense-split.engine";
import { minorToEditableMajorString, parseMajorAmountToMinor } from "@/engines/money";

describe("Minor-unit money parser (float-free)", () => {
  it("parses decimal inputs to exact integer minor units without floating-point drift", () => {
    // Classic IEEE-754 trap: 19.99 * 100 === 1998.9999999999998
    expect(parseMajorAmountToMinor("19.99", "INR")).toEqual({ ok: true, amountMinor: 1999 });
    expect(parseMajorAmountToMinor("1,000.50", "INR")).toEqual({ ok: true, amountMinor: 100050 });
    expect(parseMajorAmountToMinor("2500", "JPY")).toEqual({ ok: true, amountMinor: 2500 });
    expect(minorToEditableMajorString(100050, "INR")).toBe("1000.50");
  });

  it("rejects negative, malformed, or over-precise inputs", () => {
    expect(parseMajorAmountToMinor("-10", "INR").ok).toBe(false);
    expect(parseMajorAmountToMinor("10.123", "INR").ok).toBe(false);
    expect(parseMajorAmountToMinor("10.5", "JPY").ok).toBe(false);
  });
});

describe("Expense split engine — Equal & Exact splitting", () => {
  it("1. splits evenly between two participants", () => {
    const res = calculateEqualSplit({
      amountMinor: 240000,
      participantIds: ["user-b", "user-a"],
    });
    expect(res.allocations).toEqual([
      { userId: "user-a", shareMinor: 120000 },
      { userId: "user-b", shareMinor: 120000 },
    ]);
  });

  it("2 & 3. splits ₹1,000 (100000 paise) across 3 participants with deterministic remainder", () => {
    const res = calculateEqualSplit({
      amountMinor: 100000,
      participantIds: ["person-c", "person-a", "person-b"],
    });
    expect(res.allocations).toEqual([
      { userId: "person-a", shareMinor: 33334 },
      { userId: "person-b", shareMinor: 33333 },
      { userId: "person-c", shareMinor: 33333 },
    ]);
    expect(res.remainderUnitsDistributed).toBe(1);
    const total = res.allocations.reduce((sum, a) => sum + a.shareMinor, 0);
    expect(total).toBe(100000);
  });

  it("4 & 13. splits across many participants and stays deterministic regardless of input order", () => {
    const ids = Array.from({ length: 17 }, (_, i) => `member-${String(i).padStart(2, "0")}`);
    const reversed = [...ids].reverse();

    const first = calculateEqualSplit({ amountMinor: 100005, participantIds: ids });
    const second = calculateEqualSplit({ amountMinor: 100005, participantIds: reversed });

    expect(first.allocations).toEqual(second.allocations);
    expect(first.allocations.reduce((s, a) => s + a.shareMinor, 0)).toBe(100005);
    expect(
      first.allocations.every((a) => Number.isInteger(a.shareMinor) && a.shareMinor >= 0)
    ).toBe(true);
  });

  it("5. validates exact split allocations matching expense total", () => {
    const res = calculateExactSplit({
      amountMinor: 120000,
      allocations: [
        { userId: "person-a", shareMinor: 50000 },
        { userId: "person-b", shareMinor: 40000 },
        { userId: "person-c", shareMinor: 30000 },
      ],
    });
    expect(res.allocations.reduce((s, a) => s + a.shareMinor, 0)).toBe(120000);
  });

  it("6. rejects exact split with mismatched sum (short or excess)", () => {
    expect(() =>
      calculateExactSplit({
        amountMinor: 120000,
        allocations: [
          { userId: "person-a", shareMinor: 50000 },
          { userId: "person-b", shareMinor: 40000 },
        ],
      })
    ).toThrowError(FinancialSplitError);

    expect(() =>
      calculateExactSplit({
        amountMinor: 120000,
        allocations: [
          { userId: "person-a", shareMinor: 70000 },
          { userId: "person-b", shareMinor: 60000 },
        ],
      })
    ).toThrowError(/exceeds/i);
  });

  it("7 & 8. rejects zero and negative expense amounts or negative shares", () => {
    expect(() => calculateEqualSplit({ amountMinor: 0, participantIds: ["a"] })).toThrowError(
      FinancialSplitError
    );
    expect(() => calculateEqualSplit({ amountMinor: -500, participantIds: ["a"] })).toThrowError(
      FinancialSplitError
    );
    expect(() =>
      calculateExactSplit({
        amountMinor: 1000,
        allocations: [
          { userId: "a", shareMinor: 1200 },
          { userId: "b", shareMinor: -200 },
        ],
      })
    ).toThrowError(FinancialSplitError);
  });

  it("9 & 10. rejects duplicate participants and empty participant lists", () => {
    expect(() => calculateEqualSplit({ amountMinor: 1000, participantIds: [] })).toThrowError(
      FinancialSplitError
    );
    expect(() =>
      calculateEqualSplit({ amountMinor: 1000, participantIds: ["a", "a"] })
    ).toThrowError(/duplicate/i);
    expect(() =>
      calculateExactSplit({
        amountMinor: 1000,
        allocations: [
          { userId: "a", shareMinor: 500 },
          { userId: "a", shareMinor: 500 },
        ],
      })
    ).toThrowError(/duplicate/i);
  });

  it("11, 12, 14, 15, 16. handles single participant, large valid integer amounts, and preserves sum", () => {
    const single = calculateEqualSplit({ amountMinor: 900000, participantIds: ["aman"] });
    expect(single.allocations).toEqual([{ userId: "aman", shareMinor: 900000 }]);

    const largeAmount = 999_999_999_999; // ~10 billion major units in paise
    const largeRes = calculateExpenseSplit({
      splitType: "equal",
      amountMinor: largeAmount,
      participantIds: ["u1", "u2", "u3", "u4", "u5", "u6", "u7"],
    });
    const sum = largeRes.allocations.reduce((acc, row) => acc + row.shareMinor, 0);
    expect(sum).toBe(largeAmount);
    expect(
      largeRes.allocations.every((r) => Number.isSafeInteger(r.shareMinor) && r.shareMinor >= 0)
    ).toBe(true);
  });
});
