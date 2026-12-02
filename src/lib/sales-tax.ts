// New Jersey statewide sales tax. NJ does not allow local sales taxes,
// so Bergen County uses the single state rate.
export const NJ_SALES_TAX_RATE = 0.06625;

export const NJ_SALES_TAX_LABEL = "NJ Sales Tax 6.625%";

export const NJ_SALES_TAX_RATE_INPUT = String(NJ_SALES_TAX_RATE);

// Tax rates are stored as decimals (0.06625) but typed and shown as percents (6.625).
export const NJ_SALES_TAX_PERCENT_INPUT = "6.625";

export function taxRateToPercentInput(rate: number): string {
  return String(Number((rate * 100).toFixed(3)));
}

export function percentInputToTaxRate(percent: number): number {
  return Number((percent / 100).toFixed(5));
}
