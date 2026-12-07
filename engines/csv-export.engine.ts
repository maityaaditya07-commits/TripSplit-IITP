import { formatBasisPointsPercent, type CurrencyAnalyticsReport } from "@/engines/analytics.engine";
import { minorToEditableMajorString } from "@/engines/money";

export interface CsvExportExpenseRow {
  id: string;
  expenseDate: string;
  reportingDateKey: string;
  title: string;
  description: string;
  category: string;
  currency: string;
  amountMinor: number;
  paidByName: string;
  splitType: string;
  status: "active" | "voided";
  splitSummary: string;
  notes: string;
}

export interface CsvExportSettlementRow {
  id: string;
  status: string;
  fromUserName: string;
  toUserName: string;
  currency: string;
  amountMinor: number;
  createdAt: string;
  confirmedAt: string | null;
  disputedAt: string | null;
  cancelledAt: string | null;
  disputeReason: string | null;
  notes: string;
}

export interface TripCsvReportInput {
  tripId: string;
  tripName: string;
  originName: string;
  destinationName: string;
  tripStartDate: string;
  tripEndDate: string;
  timeZone: string;
  exportedAtIso: string;
  memberNamesById: ReadonlyMap<string, string>;
  reportsByCurrency: Readonly<Record<string, CurrencyAnalyticsReport>>;
  expenses: ReadonlyArray<CsvExportExpenseRow>;
  settlements: ReadonlyArray<CsvExportSettlementRow>;
}

/**
 * Leading invisible / formatting / control characters attackers prepend to bypass naive `^[=+-@]` checks:
 * - ASCII whitespace + controls (\t \n \r \v \f space)
 * - BOM (\uFEFF), zero-width chars (\u200B-\u200F, \u2060), NBSP (\u00A0)
 */
const LEADING_BYPASS_CHARS_RE = /^[\s\u0000-\u001F\u00A0\u200B-\u200F\u2060\uFEFF]+/;

/**
 * Characters that trigger formula/script evaluation in Excel, Google Sheets, and LibreOffice Calc,
 * including fullwidth / Unicode mathematical lookalikes.
 */
const FORMULA_TRIGGER_START_RE = /^[=+\-@\uFF1D\uFF0B\uFF0D\uFF20\u2212\uFE62\uFE63]/;

/**
 * Defense-in-depth CSV cell sanitizer & RFC 4180 encoder:
 *
 * 1. Normalizes CR/LF/TAB characters inside text values to spaces so a single cell cannot inject
 *    new CSV rows or split tab-delimited interpretations.
 * 2. Inspects the value after stripping leading whitespace/control/zero-width/BOM characters.
 *    If it begins with `=`, `+`, `-`, `@` or their Unicode/fullwidth lookalikes (`＝`, `＋`, `－`, `＠`, `−`, `﹢`, `﹣`),
 *    prepends a single quote `'` so spreadsheet applications treat the cell strictly as text.
 * 3. Quotes text values using RFC 4180 (`"` around fields, doubling embedded `"` as `""`), preventing
 *    comma, semicolon, or quote breakout attempts (e.g. `foo";=1+1`).
 *
 * Limitation:
 * Apostrophe prefixing prevents formula evaluation in Excel, Google Sheets, and LibreOffice Calc,
 * while plain-text CSV viewers will display the literal leading `'` character on flagged cells.
 */
export function sanitizeCsvTextCell(rawValue: string | number | null | undefined): string {
  if (rawValue === null || rawValue === undefined) {
    return '""';
  }
  const str = String(rawValue);
  // Collapse embedded CR/LF/TAB to spaces so multiline/tab payloads stay confined inside one cell
  const singleLine = str.replace(/[\r\n\t]+/g, " ");
  const strippedLead = singleLine.replace(LEADING_BYPASS_CHARS_RE, "");

  const neutralized = FORMULA_TRIGGER_START_RE.test(strippedLead) ? `'${singleLine}` : singleLine;

  return `"${neutralized.replace(/"/g, '""')}"`;
}

/**
 * Formats safe numeric/ASCII scalar cells without formula neutralization for clean integer/decimal columns.
 * Only permits strict digits, optional single leading minus (for net balances), and optional decimal point.
 */
export function formatSafeCsvNumericCell(value: string | number): string {
  const str = String(value).trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(str)) {
    return sanitizeCsvTextCell(str);
  }
  return str;
}

function encodeCsvRow(cells: ReadonlyArray<string>): string {
  return cells.join(",");
}

export function buildSafeCsvFilename(tripName: string, dateKey: string): string {
  const slug = tripName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const safeSlug = slug || "trip";
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : "report";
  return `tripsplit-${safeSlug}-financial-report-${safeDate}.csv`;
}

/**
 * Builds an RFC 4180 UTF-8 CSV financial report separating trip metadata, category & member
 * analytics, itemized expenses, and settlement records cleanly per currency.
 */
export function buildTripFinancialCsvReport(input: TripCsvReportInput): string {
  const rows: string[] = [];
  const currencies = Object.keys(input.reportsByCurrency).sort();

  // Header & Metadata Section
  rows.push(encodeCsvRow([sanitizeCsvTextCell("TripSplit Financial & Analytics Report")]));
  rows.push(
    encodeCsvRow([
      sanitizeCsvTextCell("Trip Name"),
      sanitizeCsvTextCell(input.tripName),
      sanitizeCsvTextCell("Route"),
      sanitizeCsvTextCell(`${input.originName} -> ${input.destinationName}`),
    ])
  );
  rows.push(
    encodeCsvRow([
      sanitizeCsvTextCell("Trip Dates"),
      sanitizeCsvTextCell(`${input.tripStartDate} to ${input.tripEndDate}`),
      sanitizeCsvTextCell("Reporting Timezone"),
      sanitizeCsvTextCell(input.timeZone),
    ])
  );
  rows.push(
    encodeCsvRow([
      sanitizeCsvTextCell("Exported At (UTC)"),
      sanitizeCsvTextCell(input.exportedAtIso),
      sanitizeCsvTextCell("Currencies Present"),
      sanitizeCsvTextCell(currencies.join(" | ")),
    ])
  );
  rows.push(
    encodeCsvRow([
      sanitizeCsvTextCell("Accounting Note"),
      sanitizeCsvTextCell(
        "Expenses and Settlement Repayments are reconciled separately. Confirmed settlements update net balances and never inflate expenditure totals."
      ),
    ])
  );
  rows.push("");

  // Per-Currency Summary, Category Breakdown & Member Summary
  for (const currency of currencies) {
    const report = input.reportsByCurrency[currency]!;
    rows.push(
      encodeCsvRow([
        sanitizeCsvTextCell(`=== CURRENCY LEDGER SUMMARY (${currency}) ===`),
        sanitizeCsvTextCell(
          `Period: ${report.reportingPeriod.fromDate} to ${report.reportingPeriod.toDate} (${report.reportingPeriod.dayCount} days)`
        ),
      ])
    );
    rows.push(
      encodeCsvRow([
        sanitizeCsvTextCell("Total Active Expenditure (Major)"),
        sanitizeCsvTextCell(
          minorToEditableMajorString(report.overview.totalExpenditureMinor, currency)
        ),
        sanitizeCsvTextCell("Total Active Expenditure (Minor)"),
        formatSafeCsvNumericCell(report.overview.totalExpenditureMinor),
        sanitizeCsvTextCell("Active Expenses"),
        formatSafeCsvNumericCell(report.overview.activeExpenseCount),
        sanitizeCsvTextCell("Voided Excluded"),
        formatSafeCsvNumericCell(report.overview.excludedVoidedCount),
      ])
    );
    rows.push(
      encodeCsvRow([
        sanitizeCsvTextCell("Confirmed Settlements (Major)"),
        sanitizeCsvTextCell(
          minorToEditableMajorString(report.settlementSummary.confirmedTotalMinor, currency)
        ),
        sanitizeCsvTextCell("Pending Recorded Settlements (Major)"),
        sanitizeCsvTextCell(
          minorToEditableMajorString(report.settlementSummary.recordedTotalMinor, currency)
        ),
        sanitizeCsvTextCell("Total Outstanding Balance (Major)"),
        sanitizeCsvTextCell(
          minorToEditableMajorString(report.balanceSummary.totalOutstandingMinor, currency)
        ),
        sanitizeCsvTextCell("Reconciled Zero-Sum"),
        sanitizeCsvTextCell(report.balanceSummary.isReconciled ? "TRUE" : "FALSE"),
      ])
    );
    rows.push("");

    // Category Section
    rows.push(encodeCsvRow([sanitizeCsvTextCell(`Category Breakdown (${currency})`)]));
    rows.push(
      encodeCsvRow([
        sanitizeCsvTextCell("Category Key"),
        sanitizeCsvTextCell("Category Label"),
        sanitizeCsvTextCell("Expense Count"),
        sanitizeCsvTextCell("Amount (Major)"),
        sanitizeCsvTextCell("Amount (Minor)"),
        sanitizeCsvTextCell("Share of Expenditure"),
      ])
    );
    for (const cat of report.categoryBreakdown) {
      rows.push(
        encodeCsvRow([
          sanitizeCsvTextCell(cat.category),
          sanitizeCsvTextCell(cat.label),
          formatSafeCsvNumericCell(cat.expenseCount),
          sanitizeCsvTextCell(minorToEditableMajorString(cat.amountMinor, currency)),
          formatSafeCsvNumericCell(cat.amountMinor),
          sanitizeCsvTextCell(formatBasisPointsPercent(cat.shareBasisPoints)),
        ])
      );
    }
    rows.push("");

    // Member Spending & Settlement Balance Section
    rows.push(encodeCsvRow([sanitizeCsvTextCell(`Member Breakdown (${currency})`)]));
    rows.push(
      encodeCsvRow([
        sanitizeCsvTextCell("Member"),
        sanitizeCsvTextCell("Membership Status"),
        sanitizeCsvTextCell("Expenses Paid (Major)"),
        sanitizeCsvTextCell("Assigned Shares (Major)"),
        sanitizeCsvTextCell("Confirmed Settlements Paid (Major)"),
        sanitizeCsvTextCell("Confirmed Settlements Received (Major)"),
        sanitizeCsvTextCell("Current Net Balance (Minor)"),
      ])
    );
    const balanceByUser = new Map(report.balanceSummary.memberBalances.map((m) => [m.userId, m]));
    for (const mem of report.memberSpending) {
      const bal = balanceByUser.get(mem.userId);
      const memberName = input.memberNamesById.get(mem.userId) ?? "Trip Member";
      rows.push(
        encodeCsvRow([
          sanitizeCsvTextCell(memberName),
          sanitizeCsvTextCell(mem.membershipStatus),
          sanitizeCsvTextCell(minorToEditableMajorString(mem.paidMinor, currency)),
          sanitizeCsvTextCell(minorToEditableMajorString(mem.assignedShareMinor, currency)),
          sanitizeCsvTextCell(
            minorToEditableMajorString(bal?.confirmedSettlementPaidMinor ?? 0, currency)
          ),
          sanitizeCsvTextCell(
            minorToEditableMajorString(bal?.confirmedSettlementReceivedMinor ?? 0, currency)
          ),
          formatSafeCsvNumericCell(bal?.netMinor ?? 0),
        ])
      );
    }
    rows.push("");
  }

  // Itemized Expense Ledger
  rows.push(encodeCsvRow([sanitizeCsvTextCell("=== EXPENSE RECORDS ===")]));
  rows.push(
    encodeCsvRow([
      sanitizeCsvTextCell("Expense ID"),
      sanitizeCsvTextCell("Expense Date (UTC Day)"),
      sanitizeCsvTextCell("Expense Timestamp"),
      sanitizeCsvTextCell("Title"),
      sanitizeCsvTextCell("Description"),
      sanitizeCsvTextCell("Category"),
      sanitizeCsvTextCell("Currency"),
      sanitizeCsvTextCell("Amount (Major)"),
      sanitizeCsvTextCell("Amount (Minor)"),
      sanitizeCsvTextCell("Paid By"),
      sanitizeCsvTextCell("Split Type"),
      sanitizeCsvTextCell("Status"),
      sanitizeCsvTextCell("Split Participants"),
      sanitizeCsvTextCell("Notes"),
    ])
  );
  if (input.expenses.length === 0) {
    rows.push(encodeCsvRow([sanitizeCsvTextCell("No matching expense records in this report.")]));
  } else {
    for (const exp of input.expenses) {
      rows.push(
        encodeCsvRow([
          sanitizeCsvTextCell(exp.id),
          sanitizeCsvTextCell(exp.reportingDateKey),
          sanitizeCsvTextCell(exp.expenseDate),
          sanitizeCsvTextCell(exp.title),
          sanitizeCsvTextCell(exp.description),
          sanitizeCsvTextCell(exp.category),
          sanitizeCsvTextCell(exp.currency),
          sanitizeCsvTextCell(minorToEditableMajorString(exp.amountMinor, exp.currency)),
          formatSafeCsvNumericCell(exp.amountMinor),
          sanitizeCsvTextCell(exp.paidByName),
          sanitizeCsvTextCell(exp.splitType),
          sanitizeCsvTextCell(exp.status),
          sanitizeCsvTextCell(exp.splitSummary),
          sanitizeCsvTextCell(exp.notes),
        ])
      );
    }
  }
  rows.push("");

  // Separate Settlement Ledger Section (never added into expenditure)
  rows.push(encodeCsvRow([sanitizeCsvTextCell("=== SETTLEMENT REPAYMENTS (SEPARATE LEDGER) ===")]));
  rows.push(
    encodeCsvRow([
      sanitizeCsvTextCell("Settlement ID"),
      sanitizeCsvTextCell("Status"),
      sanitizeCsvTextCell("From (Payer)"),
      sanitizeCsvTextCell("To (Receiver)"),
      sanitizeCsvTextCell("Currency"),
      sanitizeCsvTextCell("Amount (Major)"),
      sanitizeCsvTextCell("Amount (Minor)"),
      sanitizeCsvTextCell("Reported At"),
      sanitizeCsvTextCell("Confirmed At"),
      sanitizeCsvTextCell("Disputed At"),
      sanitizeCsvTextCell("Cancelled At"),
      sanitizeCsvTextCell("Dispute Reason"),
      sanitizeCsvTextCell("Notes"),
    ])
  );
  if (input.settlements.length === 0) {
    rows.push(encodeCsvRow([sanitizeCsvTextCell("No settlement records recorded for this trip.")]));
  } else {
    for (const st of input.settlements) {
      rows.push(
        encodeCsvRow([
          sanitizeCsvTextCell(st.id),
          sanitizeCsvTextCell(st.status),
          sanitizeCsvTextCell(st.fromUserName),
          sanitizeCsvTextCell(st.toUserName),
          sanitizeCsvTextCell(st.currency),
          sanitizeCsvTextCell(minorToEditableMajorString(st.amountMinor, st.currency)),
          formatSafeCsvNumericCell(st.amountMinor),
          sanitizeCsvTextCell(st.createdAt),
          sanitizeCsvTextCell(st.confirmedAt ?? ""),
          sanitizeCsvTextCell(st.disputedAt ?? ""),
          sanitizeCsvTextCell(st.cancelledAt ?? ""),
          sanitizeCsvTextCell(st.disputeReason ?? ""),
          sanitizeCsvTextCell(st.notes),
        ])
      );
    }
  }

  // Prepend UTF-8 BOM so spreadsheets decode currency glyphs cleanly alongside RFC 4180 CRLF lines
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}
