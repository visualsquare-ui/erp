import { describe, expect, it } from "vitest";

import {
  formatSeconds,
  getField,
  getSittings,
  parseVisitReport,
  readVisits,
  summarizeReadings,
  toViewStats,
  type OutreachVisitRow,
} from "./outreach-visits";

const SENT = "2026-12-23T15:00:00Z";
const ID = "0b9f3c1e-1111-4222-8333-444455556666";
let next = 0;
const row = (
  at: string,
  values: Partial<OutreachVisitRow> = {},
): OutreachVisitRow => ({
  id: `v${next++}`,
  page: "proposal",
  path: "",
  started_at: at,
  last_seen_at: at,
  active_seconds: 30,
  scroll_pct: 50,
  saw_price: false,
  clicks: [],
  device: "computer",
  via: null,
  browser: "b1",
  ...values,
});

describe("visit reports", () => {
  it("tells email visits from letter visits and unknown sources", () => {
    const via = (value: unknown) =>
      parseVisitReport({ slug: "yee-d43ee2", page: "proposal", via: value })?.p_via;
    expect([via("email"), via("letter"), via("ad"), via(undefined)]).toEqual([
      "email",
      "letter",
      null,
      null,
    ]);
    const [sitting] = getSittings([row(SENT, { via: "email" })], [SENT]);
    expect(sitting).toMatchObject({ email: true, letter: false });
  });

  it("keeps only known values within their limits", () => {
    expect(
      parseVisitReport({
        id: ID,
        slug: "yee-d43ee2",
        page: "a",
        path: "press/npr",
        seconds: 1e9,
        scroll: 140,
        price: "yes",
        clicks: ["call", "<script>"],
        device: "fridge",
        via: "letter",
        browser: "me@example.com",
      }),
    ).toEqual({
      p_id: ID,
      p_slug: "yee-d43ee2",
      p_page: "a",
      p_path: "press/npr",
      p_active_seconds: 86_400,
      p_scroll_pct: 100,
      p_saw_price: false,
      p_clicks: ["call"],
      p_device: null,
      p_via: "letter",
      p_browser: null,
    });
  });

  it("still accepts the first tracker, which sent no details", () => {
    const report = parseVisitReport({ slug: "a-1", page: "proposal" });
    expect(report).toMatchObject({ p_active_seconds: null, p_clicks: [] });
    expect(report?.p_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rejects unknown pages and slugs", () => {
    for (const value of [null, "x", {}, { slug: "A b", page: "a" }, { slug: "a", page: "d" }])
      expect(parseVisitReport(value)).toBeNull();
  });
});

describe("sittings", () => {
  it("joins pages opened within half an hour in the same browser", () => {
    const sittings = getSittings(
      [
        row("2026-12-23T20:00:00Z", { saw_price: true }),
        row("2026-12-23T20:01:00Z", { page: "a", active_seconds: 100 }),
        row("2026-12-23T20:03:00Z", { page: "a", path: "about", active_seconds: 20 }),
        row("2026-12-23T20:02:00Z", { browser: "b2", device: "phone" }),
        row("2026-12-23T23:00:00Z"),
      ],
      [SENT],
    );
    expect(sittings).toHaveLength(3);
    const main = sittings.find((sitting) => sitting.pages.length === 2)!;
    expect(main).toMatchObject({ seconds: 150, sawPrice: true, automatic: false });
    expect(main.pages[1]).toMatchObject({ page: "a", seconds: 120, paths: 2 });
  });

  it("counts the break from the last report, not from the opening", () => {
    const visits = [
      row("2026-12-23T20:00:00Z", { last_seen_at: "2026-12-23T20:50:00Z" }),
      row("2026-12-23T21:00:00Z", { page: "a" }),
    ];
    expect(getSittings(visits, [SENT])).toHaveLength(1);
  });

  it("ignores visits before the first email", () => {
    expect(getSittings([row("2026-12-23T14:00:00Z")], [SENT])).toEqual([]);
    expect(getSittings([row("2026-12-23T20:00:00Z")], [])).toEqual([]);
  });

  it("marks a quick visit right after sending as automatic", () => {
    const at = "2026-12-23T15:00:38Z";
    const auto = (values: Partial<OutreachVisitRow>) =>
      getSittings([row(at, values)], [SENT])[0].automatic;
    expect(auto({ active_seconds: null })).toBe(true);
    expect(auto({ active_seconds: 6 })).toBe(true);
    expect(auto({ active_seconds: 45 })).toBe(false);
    expect(
      getSittings([row("2026-12-23T18:30:00Z", { active_seconds: null })], [SENT])[0]
        .automatic,
    ).toBe(false);
  });
});

describe("interest", () => {
  const read = (...visits: OutreachVisitRow[]) => readVisits(visits, [SENT]);

  it("rises with designs, return visits and contact", () => {
    const at = "2026-12-23T20:00:00Z";
    expect(read().interest).toBeNull();
    expect(read(row(at, { active_seconds: 8 })).interest).toBe("low");
    expect(read(row(at, { active_seconds: 8 }), row(at, { page: "a" })).interest).toBe("some");
    expect(
      read(row(at, { active_seconds: 8 }), row("2026-12-23T21:30:00Z", { active_seconds: 8 }))
        .interest,
    ).toBe("some");
    expect(read(row(at, { page: "a", active_seconds: 200 })).interest).toBe("high");
    expect(
      read(row(at, { page: "a" }), row("2026-12-24T20:00:00Z")).interest,
    ).toBe("high");
    expect(read(row(at, { clicks: ["call"] })).interest).toBe("high");
    expect(read(row(at, { page: "a", clicks: ["decline"] })).interest).toBe("low");
  });

  it("does not let a mail scanner move the stage", () => {
    const reading = read(row("2026-12-23T15:00:29Z", { active_seconds: null }));
    expect(reading).toMatchObject({ count: 0, automatic: 1, interest: null });
    expect(toViewStats(reading)).toEqual({
      last_view_at: null,
      view_count: 0,
      viewed_designs: [],
    });
  });

  it("does not show unmeasured time as zero", () => {
    expect(read(row("2026-12-23T20:00:00Z", { active_seconds: null })).seconds).toBeNull();
  });
});

describe("summary", () => {
  it("counts firms by field and averages time per design", () => {
    const at = "2026-12-23T20:00:00Z";
    const item = (trade: string, ...visits: OutreachVisitRow[]) => ({
      trade,
      first_sent_at: SENT,
      last_reply_at: null,
      reading: readVisits(visits, [SENT]),
    });
    const summary = summarizeReadings([
      item("이민", row(at, { page: "a", active_seconds: 100 })),
      item("상속·세무·사업·부동산", row(at, { page: "a", active_seconds: 200 })),
      item("회계(로펌·비영리)", row(at)),
      { ...item("치과"), first_sent_at: null },
    ]);
    expect(summary.total).toMatchObject({ sent: 3, opened: 3, design: 2, replied: 0 });
    expect(summary.fields.map((field) => [field.label, field.sent])).toEqual([
      ["법률", 2],
      ["회계·세무", 1],
    ]);
    expect(summary.designs[0]).toEqual({ design: "a", firms: 2, average: 150 });
    expect(summary.designs[1].average).toBeNull();
  });

  it("puts free-form trades into fields", () => {
    expect(
      ["방문 수의사", "맞춤 가구·주방", "세무 대리(CPA)", "세무·상속", null].map(getField),
    ).toEqual(["의료", "건축·주방", "회계·세무", "법률", "업종 없음"]);
    expect(
      ["맞춤 목공", "기초·흙막이 구조 엔지니어링", "기장(부키핑)", "세무·사업 서비스", "상속·세무·사업·부동산"].map(getField),
    ).toEqual(["건축·주방", "건축·주방", "회계·세무", "회계·세무", "법률"]);
  });

  it("writes durations in Korean", () => {
    expect([5, 60, 95, 3_700].map(formatSeconds)).toEqual([
      "5초",
      "1분",
      "1분 35초",
      "1시간 1분",
    ]);
  });
});
