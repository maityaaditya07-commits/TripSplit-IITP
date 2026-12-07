import { z } from "zod";
import {
  currencyCodeSchema,
  positiveMinorAmountSchema,
  uuidSchema,
} from "@/lib/validations/common";
import { sanitizePlainText } from "@/lib/validations/trips";

export const settlementStatusSchema = z.enum(["recorded", "confirmed", "disputed", "cancelled"]);

export const settlementTimestampSchema = z
  .string()
  .trim()
  .refine((val) => {
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(val)) return false;
    const ms = Date.parse(val);
    return Number.isFinite(ms);
  }, "Timestamp must be a valid ISO date/time with timezone.");

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency key is too short.")
  .max(128, "Idempotency key is too long.")
  .optional()
  .nullable();

export const recordSettlementSchema = z
  .object({
    tripId: uuidSchema,
    toUserId: uuidSchema,
    amountMinor: positiveMinorAmountSchema,
    currency: currencyCodeSchema,
    notes: z
      .string()
      .optional()
      .transform((val) => (val ? sanitizePlainText(val) : ""))
      .pipe(z.string().max(500, "Notes must be at most 500 characters."))
      .default(""),
    settledAt: settlementTimestampSchema.optional().nullable().default(null),
    idempotencyKey: idempotencyKeySchema.default(null),
  })
  .strict();

export const confirmSettlementSchema = z
  .object({
    tripId: uuidSchema,
    settlementId: uuidSchema,
    expectedVersion: z.number().int().positive().nullable().optional().default(null),
  })
  .strict();

export const disputeSettlementSchema = z
  .object({
    tripId: uuidSchema,
    settlementId: uuidSchema,
    reason: z
      .string()
      .transform(sanitizePlainText)
      .pipe(
        z
          .string()
          .min(3, "Provide a dispute reason of at least 3 characters.")
          .max(500, "Dispute reason must be at most 500 characters.")
      ),
    expectedVersion: z.number().int().positive().nullable().optional().default(null),
  })
  .strict();

export const cancelSettlementSchema = z
  .object({
    tripId: uuidSchema,
    settlementId: uuidSchema,
    expectedVersion: z.number().int().positive().nullable().optional().default(null),
  })
  .strict();

export const settlementFilterSchema = z.object({
  status: z.enum(["confirmed", "disputed", "cancelled"]).optional(),
  fromUserId: uuidSchema.optional(),
  toUserId: uuidSchema.optional(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export type RecordSettlementInput = z.infer<typeof recordSettlementSchema>;
export type ConfirmSettlementInput = z.infer<typeof confirmSettlementSchema>;
export type DisputeSettlementInput = z.infer<typeof disputeSettlementSchema>;
export type CancelSettlementInput = z.infer<typeof cancelSettlementSchema>;
export type SettlementFilterInput = z.infer<typeof settlementFilterSchema>;
