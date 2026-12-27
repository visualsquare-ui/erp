import { describe, expect, it } from "vitest";

import { addBusinessDays, isBusinessDay, newYorkDate, toMailingDay } from "./business-days";

const after = (day: string, count: number) => toMailingDay(addBusinessDays(day, count));

describe("working days in New York", () => {
  it("skips weekends and federal holidays", () => {
    for (const day of [
      "2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31",
      "2027-06-18", "2027-07-05", "2027-09-06", "2027-10-11", "2027-11-11",
      "2027-11-25", "2027-12-24", "2027-12-31", "2027-01-02", "2027-01-03",
    ])
      expect(isBusinessDay(day), day).toBe(false);
    for (const day of ["2026-12-24", "2026-12-28", "2027-01-04", "2027-06-21"])
      expect(isBusinessDay(day), day).toBe(true);
  });

  it("gives the dates of the first campaign", () => {
    expect(after("2026-12-22", 4)).toBe("2026-12-29");
    expect(after("2026-12-23", 4)).toBe("2026-12-30");
    // Both would fall on or near New Year's Eve.
    expect(after("2026-12-24", 4)).toBe("2027-01-04");
    expect(after("2026-12-28", 4)).toBe("2027-01-04");
    expect(after("2026-12-24", 2)).toBe("2026-12-29");
    expect(after("2026-12-26", 2)).toBe("2026-12-29");
  });

  it("follows the plan's example week", () => {
    expect(after("2027-01-11", 2)).toBe("2027-01-13");
    expect(after("2027-01-12", 2)).toBe("2027-01-14");
    expect(after("2027-01-14", 2)).toBe("2027-01-19");
    expect(after("2027-01-11", 4)).toBe("2027-01-15");
  });

  it("uses the New York date late in the evening", () => {
    expect(newYorkDate("2026-12-23T01:51:00Z")).toBe("2026-12-22");
  });
});
