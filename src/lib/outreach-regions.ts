/**
 * What changes from one sales region to the next. Everything else (making, checking,
 * the order of contact, the block list) is shared. A new region is one more entry.
 */
export type OutreachRegion = {
  code: string;
  label: string;
  /** The last word of a firm's city, as in "Eden, NY". */
  places: string[];
  timeZone: string;
  timeZoneLabel: string;
  /** First and second emails together. */
  dailyLimit: number;
  open: boolean;
};

export const REGIONS: OutreachRegion[] = [
  {
    code: "us-ny-nj",
    label: "뉴욕·뉴저지",
    places: ["NY", "NJ"],
    timeZone: "America/New_York",
    timeZoneLabel: "미국 동부 시간",
    dailyLimit: 100,
    open: true,
  },
];

export function getRegion(city: string | null): OutreachRegion | null {
  const place = city?.trim().match(/([\p{L}]+)$/u)?.[1];
  return REGIONS.find((region) => place && region.places.includes(place)) ?? null;
}
