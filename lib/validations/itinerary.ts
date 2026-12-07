import { z } from "zod";
import { transportModeSchema, uuidSchema } from "@/lib/validations/common";
import { sanitizePlainText } from "@/lib/validations/trips";

function normalizeOptionalIsoTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return "__INVALID__";
  }
  return parsed.toISOString();
}

const optionalTimestampSchema = z
  .string()
  .nullable()
  .optional()
  .transform(normalizeOptionalIsoTimestamp)
  .refine((val) => val !== "__INVALID__", {
    message: "Enter a valid date and time.",
  });

const latitudeSchema = z
  .number()
  .finite("Latitude must be a finite number.")
  .min(-90, "Latitude must be between -90 and 90.")
  .max(90, "Latitude must be between -90 and 90.");

const longitudeSchema = z
  .number()
  .finite("Longitude must be a finite number.")
  .min(-180, "Longitude must be between -180 and 180.")
  .max(180, "Longitude must be between -180 and 180.");

export const stopFieldsSchema = z
  .object({
    name: z
      .string()
      .transform(sanitizePlainText)
      .pipe(
        z
          .string()
          .min(1, "Stop name cannot be empty.")
          .max(160, "Stop name must be at most 160 characters.")
      ),
    address: z
      .string()
      .nullable()
      .optional()
      .transform((val) => {
        if (!val) return null;
        const clean = sanitizePlainText(val);
        return clean.length > 0 ? clean : null;
      })
      .refine((val) => val === null || val.length <= 300, {
        message: "Address must be at most 300 characters.",
      }),
    latitude: latitudeSchema.nullable().optional().default(null),
    longitude: longitudeSchema.nullable().optional().default(null),
    arrivalAt: optionalTimestampSchema.default(null),
    departureAt: optionalTimestampSchema.default(null),
    stayDurationMinutes: z
      .number()
      .int("Stay duration must be whole minutes.")
      .min(0, "Stay duration cannot be negative.")
      .max(60 * 24 * 365, "Stay duration is out of range.")
      .nullable()
      .optional()
      .default(null),
    notes: z
      .string()
      .optional()
      .transform((val) => (val ? sanitizePlainText(val) : ""))
      .pipe(z.string().max(2000, "Stop notes must be at most 2000 characters."))
      .default(""),
  })
  .refine(
    (data) =>
      (data.latitude === null && data.longitude === null) ||
      (data.latitude !== null && data.longitude !== null),
    {
      message: "Provide both latitude and longitude, or leave both blank.",
      path: ["latitude"],
    }
  )
  .refine(
    (data) =>
      data.arrivalAt === null ||
      data.departureAt === null ||
      Date.parse(data.departureAt) >= Date.parse(data.arrivalAt),
    {
      message: "Arrival time must not occur after departure time.",
      path: ["departureAt"],
    }
  );

export const insertStopSchema = stopFieldsSchema.and(
  z.object({
    tripId: uuidSchema,
    insertAfterStopId: uuidSchema.nullable().optional().default(null),
    insertAtStart: z.boolean().optional().default(false),
    expectedVersion: z.number().int().positive().nullable().optional().default(null),
  })
);

export const updateStopSchema = stopFieldsSchema.and(
  z.object({
    tripId: uuidSchema,
    stopId: uuidSchema,
  })
);

export const deleteStopSchema = z.object({
  tripId: uuidSchema,
  stopId: uuidSchema,
  expectedVersion: z.number().int().positive().nullable().optional().default(null),
});

export const reorderStopsSchema = z.object({
  tripId: uuidSchema,
  orderedStopIds: z
    .array(uuidSchema)
    .min(1, "At least one stop is required to reorder.")
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "Duplicate stop identifiers are not permitted.",
    }),
  expectedVersion: z.number().int().positive("Invalid itinerary version."),
});

export const updateLegSchema = z
  .object({
    tripId: uuidSchema,
    legId: uuidSchema,
    transportMode: transportModeSchema,
    departureAt: optionalTimestampSchema.default(null),
    arrivalAt: optionalTimestampSchema.default(null),
    notes: z
      .string()
      .optional()
      .transform((val) => (val ? sanitizePlainText(val) : ""))
      .pipe(z.string().max(1000, "Leg notes must be at most 1000 characters."))
      .default(""),
  })
  .refine(
    (data) =>
      data.departureAt === null ||
      data.arrivalAt === null ||
      Date.parse(data.arrivalAt) >= Date.parse(data.departureAt),
    {
      message: "Leg arrival time must not occur after departure time.",
      path: ["arrivalAt"],
    }
  );

export type InsertStopInput = z.input<typeof insertStopSchema>;
export type UpdateStopInput = z.input<typeof updateStopSchema>;
export type UpdateLegInput = z.input<typeof updateLegSchema>;
