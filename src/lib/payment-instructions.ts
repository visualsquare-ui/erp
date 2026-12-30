// Visual Square takes Zelle and checks only (owner decision, December 30, 2026).

export type PaymentInstruction = {
  key: "zelle" | "check";
  label: string;
  lines: string[];
};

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
  ];
}

export function buildPaymentMemoNote(invoiceNumber: string): string {
  return `Please include invoice number ${invoiceNumber} in the payment memo.`;
}
