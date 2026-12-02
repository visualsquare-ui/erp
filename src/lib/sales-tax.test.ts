import { describe, expect, it } from "vitest";

import {
  NJ_SALES_TAX_RATE,
  percentInputToTaxRate,
  taxRateToPercentInput,
} from "./sales-tax";

describe("tax rate percent conversion", () => {
  it("shows the stored decimal rate as a percent", () => {
    expect(taxRateToPercentInput(NJ_SALES_TAX_RATE)).toBe("6.625");
    expect(taxRateToPercentInput(0)).toBe("0");
  });

  it("stores a typed percent as a decimal rate", () => {
    expect(percentInputToTaxRate(6.625)).toBe(0.06625);
    expect(percentInputToTaxRate(7)).toBe(0.07);
  });
});
