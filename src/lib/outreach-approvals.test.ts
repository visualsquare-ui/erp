import { describe, expect, it } from "vitest";

import {
  EMPTY_OUTREACH_STATS,
  findBlock,
  getFollowUp,
  getOutreachTask,
  type OutreachApprovalRow,
  type OutreachBlockRow,
  type OutreachItem,
} from "./outreach";
import { getDesignState, getSendEntry, readApprovals } from "./outreach-approvals";
import { getRegion } from "./outreach-regions";
import { readVisits } from "./outreach-visits";

const now = new Date("2027-01-04T15:00:00Z"); // Monday
const item = (values: Partial<OutreachItem> = {}): OutreachItem => ({
  ...EMPTY_OUTREACH_STATS,
  id: "1",
  created_at: "2026-12-28T00:00:00Z",
  code: "alpha",
  slug: "alpha-1",
  firm_name: "Alpha",
  contact_name: null,
  email: "a@alpha.test",
  website: "alpha.test",
  site_builder: null,
  trade: null,
  city: "Eden, NY",
  batch: null,
  outcome: null,
  outcome_at: null,
  page_down_at: null,
  memo: null,
  mailed_on: null,
  potential_score: null,
  converted_client_id: null,
  converted_job_id: null,
  events: [],
  reading: readVisits([], []),
  approvals: [],
  block: null,
  ...values,
});
const approval = (values: Partial<OutreachApprovalRow>): OutreachApprovalRow => ({
  id: "x",
  kind: "first",
  decision: "approved",
  note: null,
  to_email: "a@alpha.test",
  decided_by: "owner@test",
  decided_at: "2027-01-02T00:00:00Z",
  scheduled_for: null,
  ...values,
});
const block: OutreachBlockRow = {
  id: "b",
  proposal_id: "1",
  firm_name: "Alpha",
  email: "a@alpha.test",
  website: "alpha.test",
  reason: null,
  created_by: "owner@test",
  created_at: "2027-01-02T00:00:00Z",
};
const design = {
  slug: null,
  review_designs: ["a", "b", "c"],
  review_uploaded_at: "2027-01-01T00:00:00Z",
};

describe("the design approval", () => {
  it("asks only for uploaded designs that have no page yet", () => {
    expect(getDesignState(item(design))?.state).toBe("waiting");
    expect(getDesignState(item({ slug: null }))).toBeNull();
    expect(getDesignState(item({ ...design, slug: "alpha-1" }))).toBeNull();
    expect(getDesignState(item({ ...design, block }))).toBeNull();
  });

  it("comes back once the asked changes are uploaded, not before", () => {
    const approvals = [approval({ kind: "design", decision: "changes", note: "사진" })];
    expect(getDesignState(item({ ...design, approvals }))?.state).toBe("changes");
    expect(
      getDesignState(
        item({ ...design, approvals, review_uploaded_at: "2027-01-03T00:00:00Z" }),
      )?.state,
    ).toBe("waiting");
  });

  it("never counts as an approval to send", () => {
    const approvals = [approval({ kind: "design" })];
    expect(getSendEntry(item({ approvals }), now)?.approval).toBeNull();
  });
});

describe("the approval of an email", () => {
  const sent = {
    first_sent_at: "2026-12-28T14:00:00Z",
    last_sent_at: "2026-12-28T14:00:00Z",
    sent_count: 1,
  };

  it("holds for the approved address only", () => {
    const approvals = [approval({})];
    expect(getSendEntry(item({ approvals }), now)?.approval).not.toBeNull();
    expect(getSendEntry(item({ approvals, email: "new@alpha.test" }), now)?.approval).toBeNull();
    expect(getOutreachTask(item({ approvals }), now)?.label).toBe("Gmail에서 보내기");
  });

  it("does not carry over from the first email to the second", () => {
    const entry = getSendEntry(item({ ...sent, approvals: [approval({})] }), now);
    expect(entry).toMatchObject({ kind: "second_b", approval: null, changed: false });
  });

  it("falls away when the firm looks and the other email is due", () => {
    const reading = readVisits(
      [
        {
          id: "v",
          page: "proposal",
          path: "",
          started_at: "2026-12-30T15:00:00Z",
          last_seen_at: "2026-12-30T15:05:00Z",
          active_seconds: 200,
          scroll_pct: 80,
          saw_price: true,
          clicks: [],
          device: "computer",
          via: "email",
          browser: "c",
        },
      ],
      [sent.first_sent_at],
    );
    const entry = getSendEntry(
      item({ ...sent, reading, approvals: [approval({ kind: "second_b" })] }),
      now,
    );
    expect(entry).toMatchObject({ kind: "second_a", approval: null, changed: true });
  });

  it("shows second emails a few working days ahead, not weeks", () => {
    // Sent Monday January 4, so due Friday January 8: four working days away.
    const today = { ...sent, first_sent_at: "2027-01-04T14:00:00Z", last_sent_at: "2027-01-04T14:00:00Z" };
    expect(getSendEntry(item(today), now)).toBeNull();
    expect(getSendEntry(item(today), new Date("2027-01-05T15:00:00Z"))?.due).toBe("2027-01-08");
  });
});

describe("an email already scheduled in Gmail", () => {
  const sent = {
    first_sent_at: "2026-12-28T14:00:00Z",
    last_sent_at: "2026-12-28T14:00:00Z",
    sent_count: 1,
  };
  const scheduled_for = "2027-01-05T14:00:00Z";

  it("is marked until it goes out", () => {
    const approvals = [approval({ scheduled_for })];
    expect(getSendEntry(item({ approvals }), now)?.scheduled).toBe(approvals[0]);
    expect(getOutreachTask(item({ approvals }), now)?.label).toBe("Gmail 예약됨");
    const out = { first_sent_at: scheduled_for, last_sent_at: scheduled_for, sent_count: 1 };
    expect(getSendEntry(item({ ...out, approvals }), new Date("2027-01-08T15:00:00Z"))).toMatchObject({
      kind: "second_b",
      scheduled: null,
    });
  });

  it("holds any other email to the same firm", () => {
    const other = [approval({ kind: "second_a", scheduled_for })];
    const [row] = readApprovals([item({ ...sent, approvals: other })], now).sends;
    expect(row).toMatchObject({ kind: "second_b", approval: null });
    expect(row.holds[0]).toContain("Gmail에 다른 메일이 예약되어 있습니다");

    const moved = [approval({ scheduled_for, to_email: "old@alpha.test" })];
    expect(readApprovals([item({ approvals: moved })], now).sends[0].holds).toHaveLength(1);

    const own = [approval({ kind: "second_b", scheduled_for })];
    expect(readApprovals([item({ ...sent, approvals: own })], now).sends[0].holds).toEqual([]);
  });
});

describe("the block list", () => {
  it("covers the same firm under another code, by address or website", () => {
    expect(findBlock(item(), [block])).toBe(block);
    const again = { id: "2", email: "office@alpha.test", website: "www.Alpha.test/" };
    expect(findBlock(again, [block])).toBe(block);
    expect(findBlock({ id: "3", email: null, website: null }, [{ ...block, website: null }])).toBeNull();
  });

  it("stops the second email and holds an approval", () => {
    const sent = { first_sent_at: "2026-12-22T14:00:00Z", last_sent_at: "2026-12-22T14:00:00Z", sent_count: 1 };
    expect(getFollowUp(item({ ...sent, block }))).toBeNull();
    expect(getOutreachTask(item({ ...sent, block }), now)).toBeNull();
    expect(readApprovals([item({ block })], now).sends[0].holds).toContain(
      "연락 차단 목록에 있는 업체입니다.",
    );
  });
});

describe("regions", () => {
  it("reads the state at the end of the city", () => {
    for (const city of ["Eden, NY", "Ship Bottom and Parsippany, NJ", "NJ & NY"])
      expect(getRegion(city)?.code).toBe("us-ny-nj");
    for (const city of [null, "", "New York", "Stamford, CT"])
      expect(getRegion(city)).toBeNull();
  });

  it("holds a firm outside the open regions", () => {
    expect(readApprovals([item({ city: "Stamford, CT" })], now).sends[0].holds).toEqual([
      "아직 열지 않은 지역입니다: Stamford, CT",
    ]);
  });
});
