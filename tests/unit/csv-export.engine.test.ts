import { describe, expect, it } from "vitest";
import { calculateTripAnalytics } from "@/engines/analytics.engine";
import {
  buildSafeCsvFilename,
  buildTripFinancialCsvReport,
  formatSafeCsvNumericCell,
  sanitizeCsvTextCell,
} from "@/engines/csv-export.engine";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const ALEX = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("Stage 08 CSV Export & Formula Injection Defense", () => {
  it("neutralizes standard, whitespace-padded, control-char, and Unicode formula prefixes", () => {
    const payloads = [
      "=CMD|' /C calc'!A0",
      "+1+1",
      "-2+3",
      "@SUM(1+1)",
      "\t=1+1",
      "\r=1+1",
      "\n=1+1",
      '   =HYPERLINK("http://evil.example")',
      "\uFEFF=1+1",
      "\u200B+SUM(A1:A2)",
      "\u00A0@IMPORTXML()",
      "\uFF1D1+1", // Fullwidth equals
      "\uFF0B1+1", // Fullwidth plus
      "\uFF0D1+1", // Fullwidth minus
      "\u22121+1", // Unicode minus sign
      "\uFF20SUM()", // Fullwidth at
    ];

    for (const payload of payloads) {
      const escaped = sanitizeCsvTextCell(payload);
      // Must be RFC 4180 quoted and begin cleanly with apostrophe prefix inside quotes
      expect(escaped.startsWith("\"'")).toBe(true);
      expect(escaped.endsWith('"')).toBe(true);
      // No unescaped raw newline or tab allowed inside exported single cell
      expect(escaped).not.toMatch(/[\r\n\t]/);
    }
  });

  it("prevents comma, semicolon, quote breakout, and multiline injection attempts", () => {
    const commaBreakout = sanitizeCsvTextCell('Dinner",=CMD|"/C calc"!A0');
    expect(commaBreakout).toBe('"Dinner"",=CMD|""/C calc""!A0"');

    const semiBreakout = sanitizeCsvTextCell('Hotel";=HYPERLINK("https://evil.example")');
    expect(semiBreakout).toBe('"Hotel"";=HYPERLINK(""https://evil.example"")"');

    const multilineBreakout = sanitizeCsvTextCell("Line 1\r\n=1+1,evil");
    expect(multilineBreakout).toBe('"Line 1 =1+1,evil"');

    // Numeric formatter blocks disguised non-numeric strings
    expect(formatSafeCsvNumericCell("1200")).toBe("1200");
    expect(formatSafeCsvNumericCell("-450")).toBe("-450");
    expect(formatSafeCsvNumericCell("=1+1")).toBe('"\'=1+1"');
  });

  it("generates complete multi-section UTF-8 CSV reports for populated, empty, and multi-currency trips", () => {
    const report = calculateTripAnalytics({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-03",
      members: [
        { userId: ALEX, status: "active" },
        { userId: BEN, status: "active" },
      ],
      expenses: [
        {
          id: "e1",
          tripId: TRIP_ID,
          title: "=evil_formula_title",
          category: "food",
          amountMinor: 50000,
          currency: "INR",
          paidBy: ALEX,
          expenseDate: "2026-12-01T12:00:00Z",
          splitType: "equal",
          status: "active",
        },
        {
          id: "e2",
          tripId: TRIP_ID,
          title: "Airport Coffee",
          category: "food",
          amountMinor: 1200,
          currency: "USD",
          paidBy: BEN,
          expenseDate: "2026-12-02T09:00:00Z",
          splitType: "equal",
          status: "active",
        },
      ],
      splits: [
        { id: "s1", expenseId: "e1", tripId: TRIP_ID, userId: ALEX, shareMinor: 25000 },
        { id: "s2", expenseId: "e1", tripId: TRIP_ID, userId: BEN, shareMinor: 25000 },
        { id: "s3", expenseId: "e2", tripId: TRIP_ID, userId: ALEX, shareMinor: 600 },
        { id: "s4", expenseId: "e2", tripId: TRIP_ID, userId: BEN, shareMinor: 600 },
      ],
      settlements: [
        {
          id: "st1",
          tripId: TRIP_ID,
          fromUserId: BEN,
          toUserId: ALEX,
          amountMinor: 10000,
          currency: "INR",
          status: "confirmed",
        },
      ],
    });

    const csv = buildTripFinancialCsvReport({
      tripId: TRIP_ID,
      tripName: 'Jaipur, "Royal" Circuit',
      originName: "Delhi",
      destinationName: "Jaipur",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-03",
      timeZone: "UTC",
      exportedAtIso: "2026-12-07T15:00:00.000Z",
      memberNamesById: new Map([
        [ALEX, "Alex Sharma"],
        [BEN, "+Ben Formula"],
      ]),
      reportsByCurrency: report.reportsByCurrency,
      expenses: [
        {
          id: "e1",
          expenseDate: "2026-12-01T12:00:00Z",
          reportingDateKey: "2026-12-01",
          title: "=evil_formula_title",
          description: 'Lunch\nwith commas, quotes "here"',
          category: "food",
          currency: "INR",
          amountMinor: 50000,
          paidByName: "Alex Sharma",
          splitType: "equal",
          status: "active",
          splitSummary: "+Ben Formula: 250.00 | Alex Sharma: 250.00",
          notes: "-negative note",
        },
      ],
      settlements: [
        {
          id: "st1",
          status: "confirmed",
          fromUserName: "+Ben Formula",
          toUserName: "Alex Sharma",
          currency: "INR",
          amountMinor: 10000,
          createdAt: "2026-12-02T10:00:00Z",
          confirmedAt: "2026-12-02T11:00:00Z",
          disputedAt: null,
          cancelledAt: null,
          disputeReason: null,
          notes: "@mention note",
        },
      ],
    });

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("=== CURRENCY LEDGER SUMMARY (INR) ===");
    expect(csv).toContain("=== CURRENCY LEDGER SUMMARY (USD) ===");
    expect(csv).toContain("=== EXPENSE RECORDS ===");
    expect(csv).toContain("=== SETTLEMENT REPAYMENTS (SEPARATE LEDGER) ===");
    expect(csv).toContain('"\'=evil_formula_title"');
    expect(csv).toContain('"\'+Ben Formula"');
    expect(csv).toContain('"\'-negative note"');
    expect(csv).toContain('"\'@mention note"');
    expect(csv).toContain('"Jaipur, ""Royal"" Circuit"');

    expect(buildSafeCsvFilename("Jaipur & Goa! 2026", "2026-12-07")).toBe(
      "tripsplit-jaipur-goa-2026-financial-report-2026-12-07.csv"
    );
  });

  it("handles zero-expense empty reports cleanly", () => {
    const empty = calculateTripAnalytics({
      tripId: TRIP_ID,
      baseCurrency: "INR",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-02",
      members: [{ userId: ALEX, status: "active" }],
      expenses: [],
      splits: [],
      settlements: [],
    });

    const csv = buildTripFinancialCsvReport({
      tripId: TRIP_ID,
      tripName: "Empty Trip",
      originName: "A",
      destinationName: "B",
      tripStartDate: "2026-12-01",
      tripEndDate: "2026-12-02",
      timeZone: "UTC",
      exportedAtIso: "2026-12-07T15:00:00.000Z",
      memberNamesById: new Map([[ALEX, "Alex"]]),
      reportsByCurrency: empty.reportsByCurrency,
      expenses: [],
      settlements: [],
    });

    expect(csv).toContain("No matching expense records in this report.");
    expect(csv).toContain("No settlement records recorded for this trip.");
  });
});
