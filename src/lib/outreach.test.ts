import { describe, expect, it } from "vitest";

import {
  byPotential,
  EMPTY_OUTREACH_STATS,
  getFollowUp,
  getLastActivity,
  getOutreachStage,
  getOutreachTask,
  isClearRefusal,
  isRejected,
  parseIncomingMessage,
  parseMailedOn,
  parsePotentialScore,
  parseRegistration,
  stripQuotedText,
  toOutreachEvent,
} from "./outreach";
import { readVisits } from "./outreach-visits";

const SENT = "2026-12-23T01:51:00Z";
const now = new Date("2026-12-24T12:00:00Z");
const base = {
  ...EMPTY_OUTREACH_STATS,
  outcome: null,
  outcome_at: null,
  code: "alpha",
  slug: "a-1",
  email: "a@b.com",
  mailed_on: null,
  potential_score: null,
  page_down_at: null,
  converted_client_id: null,
  reading: readVisits([], []),
};
const sent = { ...base, first_sent_at: SENT, last_sent_at: SENT, sent_count: 1 };
const message = {
  slug: "a-1",
  messageId: "m1",
  at: SENT,
  direction: "in" as const,
  from: "Pat <pat@b.com>",
  subject: "Re: Three website designs",
  text: "",
  auto: false,
  spam: false,
};

describe("what the current site is made with", () => {
  const firm = { code: "a", firm_name: "A" };

  it("is saved when the tool sends it and left alone when it does not", () => {
    expect(parseRegistration({ ...firm, site_builder: " Wix " })?.site_builder).toBe("Wix");
    expect(parseRegistration({ ...firm, site_builder: null })?.site_builder).toBeNull();
    expect(parseRegistration(firm)).not.toHaveProperty("site_builder");
  });
});

describe("potential score", () => {
  it("takes whole numbers from 1 to 10 and clears on empty", () => {
    for (let score = 1; score <= 10; score++)
      expect(parsePotentialScore(String(score))).toBe(score);
    expect(parsePotentialScore("")).toBeNull();
  });

  it("refuses everything else", () => {
    for (const value of ["0", "11", "-1", "7.5", "07", " 7", "1e1", "일곱", null, undefined, 7])
      expect(parsePotentialScore(value)).toBeUndefined();
  });

  it("sorts both ways, keeps ties in order and leaves unscored firms last", () => {
    const firms = [
      { id: "a", potential_score: null },
      { id: "b", potential_score: 2 },
      { id: "c", potential_score: 10 },
      { id: "d", potential_score: null },
      { id: "e", potential_score: 9 },
      { id: "f", potential_score: 10 },
    ];
    const ids = (order: "high" | "low") =>
      firms.toSorted(byPotential(order)).map(({ id }) => id).join("");
    expect(ids("high")).toBe("cfebad");
    expect(ids("low")).toBe("becfad");
  });

  it("is not sent when a firm is registered again", () => {
    expect(
      parseRegistration({ code: "a", firm_name: "A", potential_score: 3 }),
    ).not.toHaveProperty("potential_score");
  });
});

describe("postal mailing", () => {
  it("keeps the date only while the box is ticked", () => {
    expect(parseMailedOn(true, "2026-12-29")).toBe("2026-12-29");
    expect(parseMailedOn(false, "2026-12-29")).toBeNull();
  });

  it("refuses a missing or impossible date", () => {
    for (const value of [null, "", "12/29/2026", "2027-02-31", "2027-13-01"])
      expect(parseMailedOn(true, value)).toBeUndefined();
  });

  it("does not ask for an email address once a letter went out", () => {
    const noEmail = { ...base, email: null };
    expect(getOutreachTask(noEmail, now)?.label).toBe("이메일 주소 찾기");
    expect(getOutreachTask({ ...noEmail, mailed_on: "2026-12-29" }, now)).toBeNull();
    expect(getOutreachTask({ ...base, mailed_on: "2026-12-29" }, now)?.label).toBe(
      "1차 발송 승인",
    );
  });
});

describe("stage and next task", () => {
  it("moves from ready to sent, viewed and replied", () => {
    expect(getOutreachStage(base)).toBe("ready");
    expect(getOutreachStage(sent)).toBe("sent");
    expect(getOutreachStage({ ...sent, last_view_at: SENT })).toBe("viewed");
    expect(getOutreachStage({ ...sent, last_reply_at: SENT })).toBe("replied");
    expect(getOutreachStage({ ...sent, outcome: "on_hold" })).toBe("on_hold");
  });

  it("does not ask to send mail before the proposal page exists", () => {
    const making = { ...base, slug: null };
    expect(getOutreachStage(making)).toBe("making");
    expect(getOutreachTask(making, now)).toBeNull();
    expect(getOutreachStage({ ...making, outcome: "on_hold" })).toBe("on_hold");
    expect(getOutreachStage({ ...sent, slug: null })).toBe("sent");
    expect(getOutreachTask(base, now)?.label).toBe("1차 발송 승인");
  });

  it("clears a bounce once the mail is sent again", () => {
    const bounced = { ...sent, last_bounce_at: "2026-12-23T01:52:00Z" };
    expect(getOutreachStage(bounced)).toBe("bounced");
    expect(
      getOutreachStage({ ...bounced, last_sent_at: "2026-12-23T03:00:00Z" }),
    ).toBe("sent");
  });

  it("asks for one second email after four working days, then for a decision", () => {
    // Late on December 28 in New York, and the next morning.
    const early = new Date("2026-12-29T04:00:00Z");
    const later = new Date("2026-12-29T14:00:00Z");
    expect(getOutreachTask(sent, early)).toBeNull();
    expect(getFollowUp(sent)).toEqual({ kind: "b", due: "2026-12-29" });
    expect(getOutreachTask(sent, later)).toEqual({
      label: "2차 발송 승인 (안 본 고객)",
      urgent: false,
    });
    expect(getOutreachTask({ ...sent, sent_count: 2 }, later)).toBeNull();
    expect(
      getOutreachTask({ ...sent, sent_count: 2 }, new Date("2027-01-20"))?.label,
    ).toBe("거절이나 보류로 정리");
  });

  it("asks a firm that looked sooner, and changes over when it looks late", () => {
    const visit = (at: string, values = {}) => ({
      id: at,
      page: "proposal" as const,
      path: "",
      started_at: at,
      last_seen_at: at,
      active_seconds: 12,
      scroll_pct: 50,
      saw_price: false,
      clicks: [],
      device: "computer" as const,
      via: null,
      browser: "b1",
      ...values,
    });
    const seen = (...visits: ReturnType<typeof visit>[]) =>
      getFollowUp({ ...sent, reading: readVisits(visits, [SENT]) });

    expect(seen(visit("2026-12-23T15:00:00Z"))).toEqual({ kind: "a", due: "2026-12-28" });
    expect(seen(visit("2026-12-29T13:00:00Z"))).toEqual({ kind: "a", due: "2027-01-04" });
    expect(seen(visit("2026-12-23T15:00:00Z", { page: "b", active_seconds: null }))?.kind).toBe("a");
    // Not looking: a short click, an unmeasured one, and a scanner opening every page.
    expect(seen(visit("2026-12-23T15:00:00Z", { active_seconds: 4 }))?.kind).toBe("b");
    expect(seen(visit("2026-12-23T15:00:00Z", { active_seconds: null }))?.kind).toBe("b");
    expect(seen(visit("2026-12-23T01:51:20Z", { page: "a", active_seconds: 2 }))?.kind).toBe("b");
    // Two short looks on different days are a look.
    expect(
      seen(
        visit("2026-12-24T15:00:00Z", { active_seconds: 4 }),
        visit("2026-12-23T15:00:00Z", { active_seconds: 4 }),
      ),
    ).toEqual({ kind: "a", due: "2026-12-29" });
    expect(seen(visit("2026-12-23T15:00:00Z", { clicks: ["decline"] }))).toBeNull();
  });

  it("has no second email after an answer, a bounce, a decision or a second mail", () => {
    for (const values of [
      { last_reply_at: "2026-12-24T10:00:00Z" },
      { last_bounce_at: "2026-12-23T01:52:00Z" },
      { outcome: "on_hold" as const },
      { sent_count: 2 },
      { first_sent_at: null, last_sent_at: null, sent_count: 0 },
    ])
      expect(getFollowUp({ ...sent, ...values })).toBeNull();
  });

  it("puts the firm that moved last first, whether we wrote or they looked", () => {
    const opened = { ...sent, last_view_at: "2026-12-24T09:00:00Z" };
    const sentLater = { ...sent, last_sent_at: "2026-12-23T19:00:00Z" };
    const order = [base, sent, sentLater, opened].sort(
      (a, b) => getLastActivity(b) - getLastActivity(a),
    );
    expect(order).toEqual([opened, sentLater, sent, base]);
  });

  it("asks for an answer only until we have answered", () => {
    const replied = { ...sent, last_reply_at: "2026-12-23T10:00:00Z" };
    expect(getOutreachTask(replied, now)?.label).toBe("답장하기");
    expect(getOutreachTask({ ...replied, declined: true }, now)?.label).toBe(
      "거절로 보임, 확인",
    );
    expect(
      getOutreachTask({ ...replied, last_sent_at: "2026-12-23T11:00:00Z" }, now),
    ).toBeNull();
  });

  it("brings a closed firm back when it writes again", () => {
    const held = { ...sent, outcome: "on_hold" as const, outcome_at: "2026-12-24T00:00:00Z" };
    expect(getOutreachTask({ ...held, last_reply_at: "2026-12-23T10:00:00Z" }, now)).toBeNull();
    expect(getOutreachTask({ ...held, last_reply_at: "2026-12-24T10:00:00Z" }, now)?.label).toBe("답장하기");
  });

  it("sets a refused firm apart until it writes again", () => {
    const closed = "2026-12-24T00:00:00Z";
    const lost = { ...sent, outcome: "lost" as const, outcome_at: closed, last_reply_at: SENT };
    expect(isRejected(lost)).toBe(true);
    expect(isRejected({ ...lost, last_sent_at: "2026-12-24T01:00:00Z" })).toBe(true);
    expect(isRejected({ ...lost, last_reply_at: "2026-12-24T10:00:00Z" })).toBe(false);
    expect(isRejected({ ...lost, outcome: null, outcome_at: null })).toBe(false);
    expect(isRejected({ ...lost, outcome: "on_hold" as const })).toBe(false);
  });

  it("keeps the promise to take the page down", () => {
    const lost = { ...sent, outcome: "lost" as const };
    expect(getOutreachTask(lost, now)?.label).toBe("제안서 내리기");
    expect(getOutreachTask({ ...lost, page_down_at: SENT }, now)).toBeNull();
  });
});

describe("mail", () => {
  const quoted =
    'Looks great, call me.\n\nOn Tue, Dec 22, 2026 at 8:51 PM Jaemin Koo <hello@visualsquare.com>\nwrote:\n> If it is not for you, reply "no thanks"';

  it("does not read our own quoted words as a refusal", () => {
    expect(stripQuotedText(quoted)).toBe("Looks great, call me.");
    expect(toOutreachEvent({ ...message, text: quoted })).toMatchObject({
      kind: "reply",
      declined: false,
      snippet: "Looks great, call me.",
    });
  });

  it("strips an Outlook quote", () => {
    expect(
      stripQuotedText("Yes\nFrom: Jaemin Koo\nSent: Tuesday\nreply no thanks"),
    ).toBe("Yes");
  });

  it("flags a refusal", () => {
    expect(toOutreachEvent({ ...message, text: "No thanks." })?.declined).toBe(true);
    expect(
      toOutreachEvent({ ...message, subject: "No thanks: Pico" })?.declined,
    ).toBe(true);
  });

  it("closes a firm only on a short, plain refusal", () => {
    for (const text of ["Not interested.", "No thanks.", "No, thank you. Happy holidays!", "Please remove me from your list."])
      expect(isClearRefusal(text)).toBe(true);
    for (const text of [
      "",
      "Looks great, call me.",
      "Not interested in the monthly plan, but I like design A.",
      "No thanks to the logo. What does the website cost?",
      `We would love to talk. ${"Our office has been open for years. ".repeat(5)} Unsubscribe`,
    ])
      expect(isClearRefusal(text)).toBe(false);
  });

  it("ignores our own scheduled mail that has not gone out", () => {
    const from = "Jaemin Koo <hello@visualsquare.com>";
    expect(toOutreachEvent({ ...message, from, text: "No thanks." })).toBeNull();
    expect(toOutreachEvent({ ...message, from, direction: "out" })?.kind).toBe("sent");
  });

  it("separates bounces, delays and automatic answers", () => {
    const from = "Mail Delivery Subsystem <mailer-daemon@googlemail.com>";
    expect(
      toOutreachEvent({ ...message, from, subject: "Delivery Status Notification (Failure)" })?.kind,
    ).toBe("bounce");
    expect(
      toOutreachEvent({ ...message, from, subject: "Delivery Status Notification (Delay)" }),
    ).toBeNull();
    expect(
      toOutreachEvent({ ...message, from: "mailer-daemon <pat@b.com>" })?.kind,
    ).toBe("reply");
    expect(
      toOutreachEvent({ ...message, auto: true, text: "Out of office" })?.kind,
    ).toBe("auto_reply");
  });

  it("rejects malformed input", () => {
    expect(parseIncomingMessage({ ...message, at: "x" })).toBeNull();
    expect(parseIncomingMessage({ ...message, slug: "../a" })).toBeNull();
    expect(parseIncomingMessage(message)?.at).toBe("2026-12-23T01:51:00.000Z");
    expect(parseRegistration({ code: "a" })).toBeNull();
    expect(parseRegistration({ code: "a", firm_name: "A" })?.slug).toBeNull();
  });

  it("keeps two or three designs uploaded for review", () => {
    const designs = (review_designs: unknown) =>
      parseRegistration({
        code: "a",
        firm_name: "A",
        review_designs,
        review_uploaded_at: "2026-12-29T11:24:06.000Z",
      })?.review_designs;
    expect(designs(["a", "b"])).toEqual(["a", "b"]);
    expect(designs(["a", "b", "c"])).toEqual(["a", "b", "c"]);
    expect(designs(["a"])).toBeNull();
    expect(designs(["a", "b", "c", "d"])).toBeNull();
    expect(designs(["a", "../b"])).toBeNull();
  });
});
