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

/**
 * Returns up to two uppercase initials for avatar fallbacks.
 */
export function getInitials(name: string, fallback: string = "TS"): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || fallback;
}

/**
 * Formats an ISO timestamp in en-IN short date + time format.
 */
export function formatDateTime(iso: string | null | undefined, fallback: string = "—"): string {
  if (!iso) return fallback;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

/**
 * Formats a YYYY-MM-DD calendar date in UTC without timezone shift.
 */
export function formatShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

/**
 * Converts an ISO timestamp to an HTML datetime-local input value string.
 */
export function toDateTimeLocalValue(
  iso: string | null | undefined,
  includeSeconds: boolean = false
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return includeSeconds ? `${base}:${pad(d.getSeconds())}` : base;
}
