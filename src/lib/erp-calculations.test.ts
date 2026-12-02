import { describe, expect, it } from "vitest";

import {
  calculateInvoiceDraft,
  calculateOutstandingAp,
  calculateOutstandingAr,
  calculateProjectMargin,
  isExtraRevision,
} from "./erp-calculations";

describe("calculateInvoiceDraft", () => {
  it("calculates subtotal, line-level sales tax, and total", () => {
    expect(
      calculateInvoiceDraft([
        { quantity: 1, unitPrice: 1850, isTaxable: false, taxRate: 0 },
        { quantity: 2, unitPrice: 100, isTaxable: true, taxRate: 0.06625 },
      ]),
    ).toEqual({
      subtotal: 2050,
      discount: 0,
      tax: 13.25,
      total: 2063.25,
    });
  });

  it("applies a percent discount before tax", () => {
    expect(
      calculateInvoiceDraft(
        [
          { quantity: 1, unitPrice: 800, isTaxable: false, taxRate: 0 },
          { quantity: 2, unitPrice: 100, isTaxable: true, taxRate: 0.06625 },
        ],
        { type: "percent", value: 10 },
      ),
    ).toEqual({
      subtotal: 1000,
      discount: 100,
      tax: 11.93,
      total: 911.93,
    });
  });

  it("applies a dollar discount before tax", () => {
    expect(
      calculateInvoiceDraft(
        [{ quantity: 1, unitPrice: 500, isTaxable: true, taxRate: 0.06625 }],
        { type: "amount", value: 50 },
      ),
    ).toEqual({
      subtotal: 500,
      discount: 50,
      tax: 29.81,
      total: 479.81,
    });
  });

  it("never discounts more than the subtotal", () => {
    expect(
      calculateInvoiceDraft(
        [{ quantity: 1, unitPrice: 200, isTaxable: false, taxRate: 0 }],
        { type: "amount", value: 500 },
      ),
    ).toEqual({ subtotal: 200, discount: 200, tax: 0, total: 0 });

    expect(
      calculateInvoiceDraft(
        [{ quantity: 1, unitPrice: 200, isTaxable: false, taxRate: 0 }],
        { type: "percent", value: 150 },
      ),
    ).toEqual({ subtotal: 200, discount: 200, tax: 0, total: 0 });
  });

  it("ignores a discount with no type or a non-positive value", () => {
    const lines = [
      { quantity: 1, unitPrice: 100, isTaxable: false, taxRate: 0 },
    ];

    expect(calculateInvoiceDraft(lines, { type: null, value: 10 }).discount).toBe(0);
    expect(
      calculateInvoiceDraft(lines, { type: "percent", value: -5 }).discount,
    ).toBe(0);
  });
});

describe("ledger calculations", () => {
  it("calculates outstanding AR and AP", () => {
    expect(
      calculateOutstandingAr([
        { total: 500, paidAmount: 100, status: "sent" },
        { total: 300, paidAmount: 300, status: "paid" },
        { total: 200, paidAmount: 0, status: "overdue" },
      ]),
    ).toBe(600);

    expect(
      calculateOutstandingAp([
        { amount: 400, status: "received" },
        { amount: 250, status: "paid" },
      ]),
    ).toBe(400);
  });

  it("calculates project margin and margin rate", () => {
    expect(
      calculateProjectMargin({
        invoiceTotal: 5000,
        vendorBillTotal: 1400,
        laborCost: 600,
      }),
    ).toEqual({
      margin: 3000,
      marginRate: 0.6,
    });
  });
});

describe("isExtraRevision", () => {
  it("flags proof versions beyond included revisions", () => {
    expect(isExtraRevision(4, 3)).toBe(true);
    expect(isExtraRevision(3, 3)).toBe(false);
  });
});
