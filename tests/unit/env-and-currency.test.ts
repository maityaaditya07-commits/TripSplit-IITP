import { describe, expect, it } from "vitest";
import { formatMinorCurrency } from "@/lib/utils";
import { currencyCodeSchema, positiveMinorAmountSchema } from "@/lib/validations/common";

describe("Stage 01 foundation utilities", () => {
  it("formats integer minor units accurately for INR and JPY", () => {
    expect(formatMinorCurrency(125050, "INR")).toContain("1,250.50");
    expect(formatMinorCurrency(2400, "JPY", "en-US")).toBe("¥2,400");
  });

  it("validates integer minor-unit schemas strictly", () => {
    expect(positiveMinorAmountSchema.safeParse(1001).success).toBe(true);
    expect(positiveMinorAmountSchema.safeParse(10.01).success).toBe(false);
    expect(positiveMinorAmountSchema.safeParse(0).success).toBe(false);
    expect(positiveMinorAmountSchema.safeParse(-500).success).toBe(false);
    expect(currencyCodeSchema.safeParse("INR").success).toBe(true);
  });
});
