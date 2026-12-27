/** Working days in New York, as plain "YYYY-MM-DD" dates. */

const newYork = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
export const newYorkDate = (at: string | Date) => newYork.format(new Date(at));

const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const next = (day: string) => iso(Date.parse(`${day}T00:00:00Z`) + DAY);

/** The nth given weekday of a month. n = -1 is the last one. */
function nth(year: number, month: number, day: number, n: number): string {
  if (n < 0) {
    const last = Date.UTC(year, month, 0);
    return iso(last - ((new Date(last).getUTCDay() - day + 7) % 7) * DAY);
  }
  const first = Date.UTC(year, month - 1, 1);
  return iso(
    first + (((day - new Date(first).getUTCDay() + 7) % 7) + (n - 1) * 7) * DAY,
  );
}

/** Federal holidays, on the weekday when offices close for them. */
function holidays(year: number): string[] {
  const observed = (month: number, date: number) => {
    const ms = Date.UTC(year, month - 1, date);
    const day = new Date(ms).getUTCDay();
    return iso(ms + (day === 6 ? -DAY : day === 0 ? DAY : 0));
  };
  return [
    observed(1, 1),
    nth(year, 1, 1, 3),
    nth(year, 2, 1, 3),
    nth(year, 5, 1, -1),
    observed(6, 19),
    observed(7, 4),
    nth(year, 9, 1, 1),
    nth(year, 10, 1, 2),
    observed(11, 11),
    nth(year, 11, 4, 4),
    observed(12, 25),
  ];
}

export function isBusinessDay(day: string): boolean {
  const year = Number(day.slice(0, 4));
  // January 1 on a Saturday is kept on December 31 of the year before.
  return (
    ![0, 6].includes(weekday(day)) &&
    ![...holidays(year), ...holidays(year + 1)].includes(day)
  );
}

export function addBusinessDays(day: string, count: number): string {
  let current = day;
  for (let left = count; left > 0; ) {
    current = next(current);
    if (isBusinessDay(current)) left -= 1;
  }
  return current;
}

/** Offices are half empty on December 24 and 31, so mail waits for the next working day. */
export function toMailingDay(day: string): string {
  let current = day;
  while (!isBusinessDay(current) || /-12-(?:24|31)$/.test(current))
    current = next(current);
  return current;
}
