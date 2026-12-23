import { describe, expect, it } from "vitest";

import {
  buildOtherPaymentNote,
  buildPaymentMemoNote,
  getOtherPaymentTotals,
  getPaymentInstructions,
} from "./payment-instructions";

describe("getPaymentInstructions", () => {
  it("lists Zelle, Check, and Venmo with payment details", () => {
    const instructions = getPaymentInstructions();

    expect(instructions.map((instruction) => instruction.key)).toEqual([
      "zelle",
      "check",
      "venmo",
    ]);
    expect(instructions[0].lines).toContain("visualsquare@gmail.com");
    expect(instructions[1].lines.join(" ")).toContain("Visual Square LLC");
    expect(instructions[1].lines.join(" ")).toContain("Palisades Park");
    expect(instructions[2].lines).toContain("@visualsquare_ny");
  });
});

describe("buildPaymentMemoNote", () => {
  it("references the invoice number", () => {
    expect(buildPaymentMemoNote("VS-2026-0002")).toContain("VS-2026-0002");
  });
});

describe("getOtherPaymentTotals", () => {
  it("covers the processing fee for the site price and monthly hosting", () => {
    expect(getOtherPaymentTotals(500)).toEqual({ ach: 504.04, card: 515.25 });
    expect(getOtherPaymentTotals(20)).toEqual({ ach: 20.17, card: 20.91 });
  });

  it("leaves at least the invoice total after the fee", () => {
    for (const total of [1, 19.99, 20, 240, 500, 624.99, 625, 1280.45, 9000]) {
      const { ach, card } = getOtherPaymentTotals(total);
      const achFee = Math.min(Math.round(ach * 0.8), 500);
      const cardFee = Math.round(card * 2.9) + 30;

      expect(Math.round(ach * 100) - achFee).toBeGreaterThanOrEqual(
        Math.round(total * 100),
      );
      expect(Math.round(card * 100) - cardFee).toBeGreaterThanOrEqual(
        Math.round(total * 100),
      );
    }
  });

  it("caps the bank debit fee at $5", () => {
    expect(getOtherPaymentTotals(9000).ach).toBe(9005);
  });
});

describe("buildOtherPaymentNote", () => {
  it("shows both totals", () => {
    expect(buildOtherPaymentNote(500)).toContain("$504.04");
    expect(buildOtherPaymentNote(500)).toContain("$515.25");
  });
});
