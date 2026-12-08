import { describe, expect, it } from "vitest";
import {
  formatDateTime,
  formatMinorCurrency,
  formatShortDate,
  getInitials,
  toDateTimeLocalValue,
} from "@/lib/utils";

describe("shared formatting and display utilities", () => {
  it("computes initials cleanly for multi-word, single-word, and empty names", () => {
    expect(getInitials("Aditya Maity")).toBe("AM");
    expect(getInitials("Adi")).toBe("AD");
    expect(getInitials("   ", "TS")).toBe("TS");
  });

  it("formats minor currency values in en-IN locale", () => {
    expect(formatMinorCurrency(123456, "INR")).toContain("1,234.56");
    expect(formatMinorCurrency(500, "JPY")).toContain("500");
  });

  it("formats calendar dates in UTC without day-shift", () => {
    expect(formatShortDate("2026-12-25")).toContain("25 Dec 2026");
    expect(formatDateTime(null, "N/A")).toBe("N/A");
  });

  it("converts ISO strings to datetime-local with optional seconds", () => {
    const iso = new Date(2026, 11, 8, 9, 5, 7).toISOString();
    expect(toDateTimeLocalValue(iso, false)).toBe("2026-12-08T09:05");
    expect(toDateTimeLocalValue(iso, true)).toBe("2026-12-08T09:05:07");
    expect(toDateTimeLocalValue(null)).toBe("");
  });
});
