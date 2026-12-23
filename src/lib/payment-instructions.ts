// The invoice total is the price for Zelle, check or Venmo.
// Bank debit (ACH) and card are available on request at their own totals, set so
// that Visual Square keeps the full invoice amount after the processor's fee.
// They are shown as totals, not as an added fee: card rules forbid a surcharge
// on debit cards and cap it at 3% on credit cards.
// The Stripe checkout API route is not connected to these totals.

import { formatCurrency } from "./format";

export type PaymentInstruction = {
  key: "zelle" | "check" | "venmo";
  label: string;
  lines: string[];
};

export const VENMO_HANDLE = "@visualsquare_ny";

// Stripe standard US pricing, checked 2026-12-23.
const ACH_RATE = 0.008;
const ACH_FEE_CAP_CENTS = 500;
const CARD_RATE = 0.029;
const CARD_FIXED_CENTS = 30;

export function getPaymentInstructions(): PaymentInstruction[] {
  return [
    {
      key: "zelle",
      label: "Zelle",
      lines: ["visualsquare@gmail.com"],
    },
    {
      key: "check",
      label: "Check",
      lines: [
        'Payable to "Visual Square LLC"',
        "260 Broad Ave #121",
        "Palisades Park, NJ 07650",
      ],
    },
    {
      key: "venmo",
      label: "Venmo",
      lines: [VENMO_HANDLE],
    },
  ];
}

/** Totals to charge by other methods so that `total` is left after the fee. */
export function getOtherPaymentTotals(total: number) {
  const cents = Math.round(total * 100);

  if (cents <= 0) {
    return { ach: 0, card: 0 };
  }

  const ach = Math.min(
    Math.ceil(cents / (1 - ACH_RATE)),
    cents + ACH_FEE_CAP_CENTS,
  );
  const card = Math.ceil((cents + CARD_FIXED_CENTS) / (1 - CARD_RATE));

  return { ach: ach / 100, card: card / 100 };
}

export function buildOtherPaymentNote(total: number): string {
  const { ach, card } = getOtherPaymentTotals(total);

  return `The amount due is the price for Zelle, check or Venmo. Other methods are available on request: ${formatCurrency(ach)} by bank debit (ACH) or ${formatCurrency(card)} by card.`;
}

export function buildPaymentMemoNote(invoiceNumber: string): string {
  return `Please include invoice number ${invoiceNumber} in the payment memo.`;
}
