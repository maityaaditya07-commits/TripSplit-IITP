import { z } from "zod";
import { uuidSchema } from "@/lib/validations/common";

const dateKeySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be formatted as YYYY-MM-DD.")
  .refine((val) => Number.isFinite(Date.parse(`${val}T00:00:00Z`)), "Invalid calendar date.");

export const analyticsFilterSchema = z
  .object({
    fromDate: dateKeySchema.optional(),
    toDate: dateKeySchema.optional(),
    granularity: z.enum(["daily", "weekly"]).default("daily"),
    includeVoided: z.boolean().default(false),
  })
  .refine(
    (data) => {
      if (data.fromDate && data.toDate) {
        return data.fromDate <= data.toDate;
      }
      return true;
    },
    {
      message: "Start date cannot be after end date.",
      path: ["fromDate"],
    }
  );

export const analyticsTripIdSchema = uuidSchema;

export type AnalyticsFilterInput = z.infer<typeof analyticsFilterSchema>;
