import { z } from "zod";

export const uuidSchema = z.string().uuid("Invalid identifier format");

export const currencyCodeSchema = z.enum(["INR", "USD", "EUR", "GBP", "JPY", "AED", "SGD", "THB"]);

export const positiveMinorAmountSchema = z
  .number()
  .int("Monetary amounts must be stored in integer minor units")
  .positive("Amount must be greater than zero");

export const nonNegativeMinorAmountSchema = z
  .number()
  .int("Monetary amounts must be stored in integer minor units")
  .nonnegative("Amount cannot be negative");

export const transportModeSchema = z.enum([
  "car",
  "taxi",
  "bus",
  "train",
  "flight",
  "bike",
  "walking",
  "ferry",
  "other",
]);

export const expenseCategorySchema = z.enum([
  "accommodation",
  "transport",
  "food",
  "activities",
  "shopping",
  "fuel",
  "miscellaneous",
  "stay",
  "other",
]);
