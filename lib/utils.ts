import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const CURRENCY_DECIMALS: Record<string, number> = {
  INR: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  AED: 2,
  SGD: 2,
  THB: 2,
  JPY: 0,
};

/**
 * Formats an integer minor-unit monetary value (e.g. paise/cents) for display.
 * Financial arithmetic itself stays strictly in integer minor units inside `engines/`.
 */
export function formatMinorCurrency(
  amountMinor: number,
  currency: string = "INR",
  locale: string = "en-IN"
): string {
  const decimals = CURRENCY_DECIMALS[currency.toUpperCase()] ?? 2;
  const divisor = Math.pow(10, decimals);
  const major = amountMinor / divisor;

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(major);
}
