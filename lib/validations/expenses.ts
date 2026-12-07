import { z } from "zod";
import {
  currencyCodeSchema,
  expenseCategorySchema,
  nonNegativeMinorAmountSchema,
  positiveMinorAmountSchema,
  uuidSchema,
} from "@/lib/validations/common";
import { sanitizePlainText } from "@/lib/validations/trips";

export const splitTypeSchema = z.enum(["equal", "exact"]);

export const expenseTimestampSchema = z
  .string()
  .trim()
  .refine((val) => {
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(val)) return false;
    const ms = Date.parse(val);
    return Number.isFinite(ms);
  }, "Expense date/time must be a valid ISO timestamp with timezone.");

export const exactAllocationSchema = z.object({
  userId: uuidSchema,
  shareMinor: nonNegativeMinorAmountSchema,
});

const baseExpenseSchema = z.object({
  tripId: uuidSchema,
  title: z
    .string()
    .transform(sanitizePlainText)
    .pipe(
      z
        .string()
        .min(1, "Expense title cannot be empty.")
        .max(160, "Expense title must be at most 160 characters.")
    ),
  description: z
    .string()
    .optional()
    .transform((val) => (val ? sanitizePlainText(val) : ""))
    .pipe(z.string().max(1000, "Description must be at most 1000 characters."))
    .default(""),
  category: expenseCategorySchema,
  amountMinor: positiveMinorAmountSchema,
  currency: currencyCodeSchema,
  paidBy: uuidSchema,
  expenseDate: expenseTimestampSchema,
  splitType: splitTypeSchema,
  isFixedCost: z.boolean().optional().default(false),
  notes: z
    .string()
    .optional()
    .transform((val) => (val ? sanitizePlainText(val) : ""))
    .pipe(z.string().max(1000, "Notes must be at most 1000 characters."))
    .default(""),
  participantIds: z.array(uuidSchema).min(1, "Select at least one participant."),
  exactAllocations: z.array(exactAllocationSchema).optional().default([]),
  overrideUserIds: z.array(uuidSchema).optional().default([]),
  overrideReason: z
    .string()
    .nullable()
    .optional()
    .transform((val) => {
      if (!val) return null;
      const clean = sanitizePlainText(val);
      return clean.length > 0 ? clean : null;
    })
    .refine((val) => val === null || val.length <= 500, {
      message: "Override reason must be at most 500 characters.",
    }),
});

export const createExpenseSchema = baseExpenseSchema.refine(
  (data) => new Set(data.participantIds).size === data.participantIds.length,
  {
    message: "Duplicate participants are not allowed.",
    path: ["participantIds"],
  }
);

export const updateExpenseSchema = baseExpenseSchema
  .and(
    z.object({
      expenseId: uuidSchema,
      expectedVersion: z.number().int().positive("Invalid expense version."),
    })
  )
  .refine((data) => new Set(data.participantIds).size === data.participantIds.length, {
    message: "Duplicate participants are not allowed.",
    path: ["participantIds"],
  });

export const voidExpenseSchema = z.object({
  tripId: uuidSchema,
  expenseId: uuidSchema,
  expectedVersion: z.number().int().positive().nullable().optional().default(null),
});

export const expenseFilterSchema = z.object({
  search: z.string().trim().max(120).optional(),
  category: expenseCategorySchema.optional(),
  paidBy: uuidSchema.optional(),
  participantId: uuidSchema.optional(),
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  minMinor: nonNegativeMinorAmountSchema.optional(),
  maxMinor: positiveMinorAmountSchema.optional(),
  includeVoided: z.boolean().optional().default(false),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(50).default(20),
});

export type CreateExpenseInput = z.input<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;
export type ExpenseFilterInput = z.input<typeof expenseFilterSchema>;
