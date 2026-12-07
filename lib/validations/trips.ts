import { z } from "zod";
import { currencyCodeSchema, uuidSchema } from "@/lib/validations/common";
import type { TripStatus } from "@/types";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strips ASCII control characters (except newlines/tabs in descriptions) and trims whitespace.
 */
export function sanitizePlainText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

export const tripStatusSchema = z.enum(["upcoming", "active", "completed", "archived"]);

export const isoDateSchema = z
  .string()
  .trim()
  .regex(ISO_DATE_REGEX, "Date must be in YYYY-MM-DD format.")
  .refine((val) => {
    const parsed = new Date(`${val}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(val);
  }, "Enter a valid calendar date.");

export const tripFieldsSchema = z
  .object({
    name: z
      .string()
      .transform(sanitizePlainText)
      .pipe(
        z
          .string()
          .min(2, "Trip name must be at least 2 characters.")
          .max(120, "Trip name must be at most 120 characters.")
      ),
    description: z
      .string()
      .transform(sanitizePlainText)
      .pipe(z.string().max(2000, "Description must be at most 2000 characters."))
      .default(""),
    originName: z
      .string()
      .transform(sanitizePlainText)
      .pipe(
        z.string().min(1, "Origin is required.").max(160, "Origin must be at most 160 characters.")
      ),
    destinationName: z
      .string()
      .transform(sanitizePlainText)
      .pipe(
        z
          .string()
          .min(1, "Destination is required.")
          .max(160, "Destination must be at most 160 characters.")
      ),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    baseCurrency: currencyCodeSchema.default("INR"),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: "End date cannot precede start date.",
    path: ["endDate"],
  });

export const createTripSchema = tripFieldsSchema;

export const updateTripSchema = tripFieldsSchema.and(
  z.object({
    tripId: uuidSchema,
  })
);

export const transitionTripStatusSchema = z.object({
  tripId: uuidSchema,
  nextStatus: tripStatusSchema,
});

export const ALLOWED_TRIP_TRANSITIONS: Readonly<Record<TripStatus, ReadonlyArray<TripStatus>>> = {
  upcoming: ["active", "completed", "archived"],
  active: ["completed", "archived"],
  completed: ["archived"],
  archived: [],
};

export function isValidTripTransition(current: TripStatus, next: TripStatus): boolean {
  if (current === next) return false;
  return ALLOWED_TRIP_TRANSITIONS[current].includes(next);
}

export function isTripCurrencyChangeSafe(stats: {
  activeExpenseCount: number;
  nonCancelledSettlementCount: number;
}): boolean {
  return stats.activeExpenseCount === 0 && stats.nonCancelledSettlementCount === 0;
}

export type CreateTripInput = z.input<typeof createTripSchema>;
export type UpdateTripInput = z.input<typeof updateTripSchema>;
