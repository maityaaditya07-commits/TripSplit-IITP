const CURRENCY_MINOR_DECIMALS: Readonly<Record<string, number>> = {
  INR: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  AED: 2,
  SGD: 2,
  THB: 2,
  JPY: 0,
};

export function getCurrencyMinorDecimals(currency: string): number {
  return CURRENCY_MINOR_DECIMALS[currency.toUpperCase()] ?? 2;
}

/**
 * Parses a decimal major-unit user input string (e.g. "1000.50") strictly into
 * integer minor units (100050 paise) using pure string/integer arithmetic — NEVER float multiplication.
 */
export function parseMajorAmountToMinor(
  rawInput: string,
  currency: string = "INR"
): { ok: true; amountMinor: number } | { ok: false; error: string } {
  const cleaned = rawInput.replace(/[,\s]/g, "").trim();
  if (!cleaned) {
    return { ok: false, error: "Enter an amount." };
  }

  if (cleaned.startsWith("-")) {
    return { ok: false, error: "Amount cannot be negative." };
  }

  const decimals = getCurrencyMinorDecimals(currency);
  const pattern = decimals === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{1,${decimals}})?$`);

  if (!pattern.test(cleaned)) {
    return {
      ok: false,
      error:
        decimals === 0
          ? `${currency.toUpperCase()} does not support fractional decimal places.`
          : `Enter a valid amount with up to ${decimals} decimal places.`,
    };
  }

  const [wholePart = "0", fracPart = ""] = cleaned.split(".");
  const paddedFrac = fracPart.padEnd(decimals, "0");
  const combinedStr = `${wholePart}${paddedFrac}`.replace(/^0+(?=\d)/, "");
  const amountMinor = Number(combinedStr);

  if (!Number.isSafeInteger(amountMinor)) {
    return { ok: false, error: "Amount exceeds safe integer precision." };
  }

  return { ok: true, amountMinor };
}

/**
 * Formats an integer minor-unit amount as an exact editable decimal string (e.g. 10050 -> "100.50").
 */
export function minorToEditableMajorString(amountMinor: number, currency: string = "INR"): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    return "0";
  }
  const decimals = getCurrencyMinorDecimals(currency);
  if (decimals === 0) {
    return String(amountMinor);
  }
  const factor = Math.pow(10, decimals);
  const whole = Math.floor(amountMinor / factor);
  const frac = String(amountMinor % factor).padStart(decimals, "0");
  return `${whole}.${frac}`;
}
