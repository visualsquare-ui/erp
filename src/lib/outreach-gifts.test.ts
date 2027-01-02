import { describe, expect, it } from "vitest";

import { getSendEntry } from "./outreach-approvals";
import { getRecordHolds } from "./outreach-email";
import { getGiftDesigns, getPageDesigns, isGift } from "./outreach-gifts";
import { readOutreachItems } from "./outreach-items";
import { getFollowUp, getOutreachStage, getOutreachTask } from "./outreach";

const CREATED = "2026-12-29T18:17:00Z";
const visit = (started_at: string) => ({
  id: started_at,
  page: "a",
  path: "",
  started_at,
  last_seen_at: started_at,
  active_seconds: 40,
  scroll_pct: 80,
  saw_price: false,
  clicks: [],
  device: "phone",
  via: null,
  browser: "b1",
});
const row = (code: string, values = {}) => ({
  id: code,
  created_at: CREATED,
  code,
  slug: `${code}-1`,
  firm_name: code,
  contact_name: null,
  email: null,
  website: null,
  site_builder: null,
  trade: null,
  city: "Fort Lee, NJ",
  batch: null,
  outcome: null,
  outcome_at: null,
  page_down_at: null,
  memo: null,
  mailed_on: null,
  potential_score: null,
  converted_client_id: null,
  converted_job_id: null,
  outreach_events: [],
  outreach_visits: [visit("2026-12-31T15:00:00Z")],
  outreach_approvals: [],
  ...values,
});
/** Enough of the client for the three reads; every filter returns the same rows. */
const client = (rows: unknown[]) => {
  const query = (data: unknown[]) => {
    const chain: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown) => resolve({ data, error: null }),
    };
    for (const name of ["select", "neq", "order", "limit", "is"]) chain[name] = () => chain;
    return chain;
  };
  return {
    from: (table: string) => query(table === "outreach_proposals" ? rows : []),
  } as unknown as Parameters<typeof readOutreachItems>[0];
};

describe("websites given as a thank-you", () => {
  it("shows visits without any email, and only for gifts", async () => {
    const { items } = await readOutreachItems(client([row("mundus"), row("alpha")]));
    expect(items.map((item) => [item.code, item.view_count, getOutreachStage(item)])).toEqual([
      ["mundus", 1, "viewed"],
      ["alpha", 0, "ready"],
    ]);
  });

  it("never reaches an email list, even with an address", async () => {
    const { items } = await readOutreachItems(
      client([
        row("mun", {
          email: "a@b.test",
          outreach_events: [{ id: "s", kind: "sent", occurred_at: CREATED, page: null, snippet: null }],
        }),
        row("mundus", { email: "c@d.test", outreach_visits: [] }),
      ]),
    );
    const now = new Date("2027-01-20T15:00:00Z");
    for (const item of items) {
      expect(getSendEntry(item, now)).toBeNull();
      expect(getFollowUp(item)).toBeNull();
      expect(getOutreachTask(item, now)).toBeNull();
      expect(getRecordHolds(item, items).join()).toContain("감사 선물");
    }
  });

  it("still asks for an answer when they write", async () => {
    const { items } = await readOutreachItems(client([row("mundus")]));
    const item = { ...items[0], last_reply_at: "2027-01-02T00:00:00Z" };
    expect(getOutreachTask(item)?.label).toBe("답장하기");
  });

  it("knows how many designs each page has", () => {
    expect(getGiftDesigns({ code: "mundus" })).toEqual(["a"]);
    expect(getGiftDesigns({ code: "alpha" })).toBeNull();
    expect(isGift({ code: "toString" })).toBe(false);
  });

  it("shows only the designs that are on a firm's page", () => {
    expect(getPageDesigns({ code: "alpha", review_designs: ["a", "b"] })).toEqual(["a", "b"]);
    expect(getPageDesigns({ code: "alpha", review_designs: null })).toEqual(["a", "b", "c"]);
    expect(getPageDesigns({ code: "mundus" })).toEqual(["a"]);
  });
});
