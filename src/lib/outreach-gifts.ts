/**
 * Websites we made as a thank-you, not as a sales proposal. Nobody writes to them
 * from the ERP, so their visits count from the day they were registered and they
 * never enter an email list. To add one: its code, and the designs on its page.
 */
const GIFTS: Record<string, readonly string[]> = {
  mun: ["a", "b", "c"],
  mundus: ["a"],
};

export const isGift = (item: { code: string }) => Object.hasOwn(GIFTS, item.code);

/** The designs on a gift's page. Null for a sales proposal. */
export const getGiftDesigns = (item: { code: string }) =>
  isGift(item) ? GIFTS[item.code] : null;

/** The designs on a firm's page. Firms registered before the list was sent have three. */
export const getPageDesigns = (item: {
  code: string;
  review_designs?: readonly string[] | null;
}): readonly string[] =>
  getGiftDesigns(item) ??
  (item.review_designs?.length ? item.review_designs : ["a", "b", "c"]);
