import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/outreach/second-email/route";
import { hasPlaceholder, NOTICE } from "@/lib/outreach-email";
import { getSecondEmail, readOptions } from "@/lib/outreach-email-server";
import { getDesignLead, renderSecondEmail } from "@/lib/outreach-second-email";
import { createServiceClient } from "@/lib/supabase/service";

vi.mock("@/lib/supabase/service", () => ({ createServiceClient: vi.fn() }));

const firm = {
  firm_name: "S.G. Bookkeeping Services Inc.",
  contact_name: "Sandra Ginez",
  slug: "sg-1",
};
const what = "Your own photograph leads. “Sandra Ginez” opens the page. Office: Nassau.";

describe("the text", () => {
  it("asks a firm that looked which design it prefers, without saying we know", () => {
    const { subject, html, text } = renderSecondEmail("a", firm, { what }, "");
    expect(subject).toBeNull();
    expect(text).toBe(
      [
        "Hi Sandra,",
        "I wanted to see if any of the three designs we created for S.G. Bookkeeping Services Inc. caught your eye.",
        "If you like certain elements from different designs, we can combine them and tailor the website to better reflect your business.",
        "View the three designs again →\nhttps://visualsquare.com/proposals/sg-1?source=email",
        "Even a quick reply with A, B, or C would be helpful. I’d love to know which direction you prefer.",
        "Best regards,",
        "Jaemin Koo\nVisual Square LLC\n(201) 500-8842\nhello@visualsquare.com\n2160 N Central Rd., Fort Lee, NJ 07024",
        NOTICE,
      ].join("\n\n"),
    );
    expect(html).toContain("<b>A, B, or C</b>");
    expect(html).not.toMatch(/<img|\$500|\.pdf/);
    expect(text).not.toMatch(/noticed|saw that|clicked|viewed/i);
  });

  it("speaks of two designs to a firm that has two", () => {
    const looked = renderSecondEmail("a", firm, { what }, "", ["a", "b"]).text;
    expect(looked).toContain("if either of the two designs we created");
    expect(looked).toContain("View the two designs again →");
    expect(looked).toContain("a quick reply with A or B would");
    const unseen = renderSecondEmail("b", firm, { what }, "cid:att0", ["a", "b"]).text;
    expect(unseen).toContain("Explore both website designs →");
    expect(looked + unseen).not.toMatch(/three/i);
  });

  it("shows a firm that did not look another design, with the price", () => {
    const { subject, html, text } = renderSecondEmail("b", firm, { what }, "cid:att0");
    expect(subject).toBe("Another website design idea for S.G. Bookkeeping Services Inc.");
    expect(text).toContain("we created for S.G. Bookkeeping Services Inc.\n");
    expect(text).toContain(
      "This concept takes a different visual approach. Your own photograph leads. “Sandra Ginez” opens the page.\n",
    );
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html.match(/proposals\/sg-1\?source=email/g)).toHaveLength(2);
    expect(html).toContain(
      "<b>one-time fee of $500, with no upfront payment or required monthly subscription.</b>",
    );
    expect(hasPlaceholder(subject!, html, text)).toBe(false);
  });

  it("does not cut a description at an initial or a title", () => {
    for (const whole of [
      '"Adrian T. Solomon, Esq." opens the page.',
      "On a pale green ground, the portraits of you and Mr. Kayser stand side by side.",
      '"Mungillo & McMaster CPA’s PC." opens the page.',
    ])
      expect(getDesignLead(`${whole} The picture was generated for this study.`)).toBe(whole);
  });
});

const page = (order: string) =>
  `<title>alpha Inc.</title>${[...order]
    .map((d) => `<h3 id="h-${d}">Design ${d.toUpperCase()}</h3><a></a><p class="what">Words &amp; pictures of ${d}, set out for the person who opens the page.</p>`)
    .join("")}`;
const row = (code: string, values = {}) => ({
  id: code,
  code,
  slug: `${code}-aaaaaa`,
  firm_name: `${code} Inc.`,
  contact_name: null,
  city: "Eden, NY",
  email: `${code}@example.test`,
  outcome: null,
  outcome_at: null,
  page_down_at: null,
  outreach_events: [],
  outreach_visits: [],
  ...values,
});
const visits = [
  {
    id: "v", page: "a", path: "", started_at: "2026-12-23T15:00:00Z", last_seen_at: "2026-12-23T15:00:00Z",
    active_seconds: 40, scroll_pct: 50, saw_price: false, clicks: [], device: null, via: null, browser: null,
  },
];
const sentAt = "2026-12-22T15:00:00Z";
/** Reads only: anything but select() is missing here and would throw. */
const database = () => {
  const tables: Record<string, unknown[]> = {
    outreach_proposals: [
      row("alpha"),
      row("beta", { outreach_visits: visits }),
      row("gamma"),
      row("delta"),
    ],
    outreach_blocks: [],
    outreach_proposal_stats: ["alpha", "beta", "gamma", "delta"].map((proposal_id) => ({
      proposal_id,
      first_sent_at: sentAt,
      last_sent_at: sentAt,
      sent_count: 1,
      last_reply_at: proposal_id === "gamma" ? "2026-12-23T15:00:00Z" : null,
    })),
  };
  return {
    from: (table: string) => ({
      select: () => {
        const filters: Record<string, unknown> = {};
        const query = {
          neq: () => query,
          is: () => query,
          order: () => query,
          limit: () => query,
          eq: (key: string, value: unknown) => ((filters[key] = value), query),
          then: (done: (result: unknown) => unknown) =>
            Promise.resolve({
              error: null,
              data:
                tables[table] ??
                (filters.declined
                  ? [{ proposal_id: "delta" }]
                  : [{ source_id: `gmail:m${filters.proposal_id}` }]),
            }).then(done),
        };
        return query;
      },
    }),
  } as never;
};
let order = "abc";

beforeEach(() => {
  order = "abc";
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) =>
    init.method === "GET"
      ? new Response(page(order).replace("alpha", input.match(/proposals\/([a-z]+)-/)![1]))
      : new Response(null, {
          headers: { "content-type": input.endsWith(".webp") ? "image/webp" : "text/html" },
        }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("getSecondEmail", () => {
  const image = (slug: string, design: string) => `https://img.test/${slug}/${design}`;
  const get = (id: string, at = "2026-12-29T14:00:00Z") =>
    getSecondEmail(database(), { id }, image, new Date(at));

  it("splits firms by whether they looked and answers the right message", async () => {
    const [alpha, beta] = await Promise.all([get("alpha"), get("beta")]);
    expect(alpha).toMatchObject({ holds: [], design: "b", replyTo: null });
    expect(alpha!.email!.html).toContain("https://img.test/alpha-aaaaaa/b");
    expect(alpha!.email!.text).toContain("Words & pictures of b");
    expect(beta).toMatchObject({ holds: [], design: null, replyTo: "mbeta" });
    expect(JSON.stringify(alpha!.email)).not.toContain("beta");
  });

  it("shows the design the first email did not, also when that one was C", async () => {
    order = "cab";
    expect((await get("alpha"))!.design).toBe("a");
  });

  it("holds early mail, answered and refused firms, and an unreadable page", async () => {
    expect((await get("alpha", "2026-12-28T14:00:00Z"))!.holds.join()).toContain(
      "2026-12-29부터",
    );
    expect((await get("gamma"))!.holds.join()).toContain("답장이 온 업체");
    expect((await get("delta"))!.holds).toContain("수신을 거절한 주소입니다.");
    order = "ab";
    expect(await get("alpha")).toMatchObject({
      email: null,
      holds: ["제안서 페이지에서 디자인 설명을 읽지 못했습니다."],
    });
    expect(readOptions("<p>old page</p>")).toEqual([]);
  });

  it("answers the API with the list for today, then one firm at a time", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-29T14:00:00Z"), toFake: ["Date"] });
    vi.mocked(createServiceClient).mockReturnValue(database());
    vi.stubEnv("OUTREACH_SYNC_SECRET", "right");
    const call = async (query: string, secret = "right") =>
      GET(
        new Request(`https://erp.test/api/outreach/second-email${query}`, {
          headers: { authorization: `Bearer ${secret}` },
        }),
      );
    expect((await call("", "wrong")).status).toBe(401);
    expect((await call("?slug=nobody")).status).toBe(404);

    const { due } = await (await call("")).json();
    expect(due.map((item: { code: string; kind: string }) => [item.code, item.kind])).toEqual([
      ["beta", "a"],
      ["alpha", "b"],
      ["delta", "b"],
    ]);
    const ready = await (await call("?slug=alpha-aaaaaa")).json();
    expect(ready.email).toMatchObject({
      to: "alpha@example.test",
      design: "b",
      image: "https://visualsquare.com/proposals/alpha-aaaaaa/img/b-desk.webp",
    });
    expect((await (await call("?slug=delta-aaaaaa")).json()).email).toBeNull();
  });
});
