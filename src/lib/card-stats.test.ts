import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildCardReport,
  getCardSums,
  parseCardSums,
  readCardPeriod,
} from "@/lib/card-stats";

const events = ["make", "send", "open", "end", "got", "back", "from_card", "from_kakao", "from_search", "from_social", "from_else"];
const row = (day: string, season: string, counts: Record<string, number>) => [
  day,
  season,
  ...events.map((event) => counts[event] ?? 0),
];
const now = new Date("2026-12-27T03:00:00Z"); // still December 26 in New York
const report = (rows: unknown[], days = 7) =>
  buildCardReport(parseCardSums({ events, rows }), days, now);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("card report", () => {
  it("adds up only the days of the period, by the date in New York", () => {
    const result = report([
      row("2026-12-19", "christmas", { make: 100 }),
      row("2026-12-20", "christmas", { make: 5, open: 2 }),
      row("2026-12-26", "christmas", { make: 1 }),
      row("2026-12-26", "newyear", { make: 7, send: 3, open: 9, end: 4 }),
    ]);

    expect(result.totals).toEqual({ made: 13, sent: 3, opened: 11, finished: 4 });
    expect(result.byDay.map(({ key, made }) => [key, made])).toEqual([
      ["2026-12-26", 8],
      ["2026-12-20", 5],
    ]);
    expect(result.bySeason.map(({ label, made }) => [label, made])).toEqual([
      ["새해", 7],
      ["크리스마스", 6],
    ]);
  });

  it("holds the resend rate back until enough devices got a card", () => {
    const at = (got: number) =>
      report([row("2026-12-26", "newyear", { got, back: 5 })]).resend;

    expect(at(99)).toEqual({ receivers: 99, resent: 5, rate: null });
    expect(at(100).rate).toBe(0.05);
  });

  it.each([
    [{ from_search: 29 }, "아직 판단하기"],
    [{ from_card: 20, from_search: 3, from_social: 3, from_else: 4 }, "모르는 사람도"],
    [{ from_card: 20, from_kakao: 5, from_search: 2, from_else: 3 }, "아는 사이로"],
    [{ from_card: 5, from_else: 30 }, "단정하기 어렵습니다"],
  ])("says who comes: %o", (counts, words) => {
    expect(report([row("2026-12-26", "newyear", counts)]).verdict).toContain(words);
  });

  it("gives shares that add up, and zeros when nothing was counted", () => {
    const { arrivals, sources } = report([
      row("2026-12-26", "newyear", { from_card: 3, from_else: 1 }),
    ]);
    expect(arrivals).toBe(4);
    expect(sources.map(({ share }) => share)).toEqual([0.75, 0, 0, 0, 0.25]);

    const empty = report([]);
    expect(empty.sources.every(({ share }) => share === 0)).toBe(true);
    expect(empty.byDay).toEqual([]);
  });
});

describe("period", () => {
  it("takes only the periods on the page", () => {
    expect(["7", "60", "5", "x", undefined, ["7"]].map(readCardPeriod)).toEqual([7, 60, 14, 14, 14, 14]);
  });
});

describe("reading the card site", () => {
  it.each([
    null,
    {},
    { events, rows: [["2026-12-26", "newyear", 1]] },
    { events: ["make"], rows: [["2026-12-26", "newyear", "1"]] },
  ])("refuses an answer of another shape: %j", (body) => {
    expect(() => parseCardSums(body)).toThrow();
  });

  it("sends the key and reads the answer", async () => {
    vi.stubEnv("CARD_STATS_KEY", "k");
    const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({ events: ["make"], days: 60, rows: [["2026-12-26", "newyear", 2]] }),
    );
    vi.stubGlobal("fetch", fetched);

    expect((await getCardSums())?.rows).toEqual([
      { day: "2026-12-26", season: "newyear", counts: [2] },
    ]);
    expect(fetched.mock.calls[0][0]).toBe("https://card.visualsquare.com/api/count/sums?days=60");
    expect(fetched.mock.calls[0][1].headers).toEqual({ authorization: "Bearer k" });
  });

  it("gives null without a key, on an error status and when the site is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getCardSums()).toBeNull();

    vi.stubEnv("CARD_STATS_KEY", "k");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    expect(await getCardSums()).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await getCardSums()).toBeNull();
  });
});
