import { describe, expect, it } from "vitest";

import { EMPTY_OUTREACH_STATS } from "./outreach";
import {
  GMAIL_IMAGE_SRC,
  getFirstEmailHolds,
  getGreeting,
  getPageDesigns,
  hasPlaceholder,
  renderFirstEmail,
  withEmailSource,
  type FirstEmailCandidate,
  type ProposalAssets,
} from "./outreach-email";

const sandra = {
  firm_name: "S.G. Bookkeeping Services Inc.",
  contact_name: "Sandra Ginez",
  slug: "sgbookkeeping-16676b",
};
const unnamed = {
  firm_name: 'Oak & "Pine" <Law> Group',
  contact_name: null,
  slug: "oakpine-abc123",
};
const READY: ProposalAssets = {
  namesFirm: true,
  images: { a: true, b: true, c: true },
  options: [],
  designs: { a: true, b: true, c: true },
};
const candidate = (
  values: Partial<FirstEmailCandidate> = {},
): FirstEmailCandidate => ({
  ...EMPTY_OUTREACH_STATS,
  id: "1",
  created_at: "2026-12-26T00:00:00Z",
  code: "sgbookkeeping",
  website: "example.test",
  site_builder: null,
  email: "sandra@example.test",
  trade: null,
  city: "Fort Lee, NJ",
  batch: 16,
  outcome: null,
  outcome_at: null,
  page_down_at: null,
  memo: null,
  mailed_on: null,
  potential_score: null,
  converted_client_id: null,
  converted_job_id: null,
  ...sandra,
  ...values,
});

describe("a firm with two designs", () => {
  const TWO: ProposalAssets = {
    ...READY,
    images: { a: true, b: true, c: false },
    designs: { a: true, b: true, c: false },
    options: [
      { design: "a", what: "First." },
      { design: "b", what: "Second." },
    ],
  };

  it("is written about as two, and does not wait for a design C", () => {
    const designs = getPageDesigns(TWO);
    const { subject, text } = renderFirstEmail(sandra, GMAIL_IMAGE_SRC, designs);
    expect(subject).toBe("Two new website designs for S.G. Bookkeeping Services Inc.");
    expect(text).toContain("created two new website concepts");
    expect(text).toContain("Explore both website designs →");
    expect(text).not.toMatch(/three/i);
    expect(getFirstEmailHolds(candidate(), [candidate()], TWO)).toEqual([]);
  });

  it("still waits for C when the page could not be read as two designs", () => {
    expect(getFirstEmailHolds(candidate(), [candidate()], { ...TWO, options: [] })).toEqual([
      "준비되지 않은 디자인이 있습니다: C",
    ]);
  });
});

describe("first proposal email", () => {
  it("uses the approved words in the approved order", () => {
    const { subject, text } = renderFirstEmail(sandra, GMAIL_IMAGE_SRC);
    expect(subject).toBe("Three new website designs for S.G. Bookkeeping Services Inc.");
    expect(text).toBe(`Hi Sandra,

I’m Jaemin from Visual Square, a design studio in Fort Lee, NJ. We reviewed the website for S.G. Bookkeeping Services Inc. and created three new website concepts specifically for your business.

Here’s one of the designs we prepared for you.

Explore all three website designs →
https://visualsquare.com/proposals/sgbookkeeping-16676b?source=email

If you like a design, we can customize and launch your website for a one-time fee of $500. No upfront payment and no required monthly subscription.

Which design feels right for your business? I’d love to hear your thoughts.

Best regards,

Jaemin Koo
Visual Square LLC
(201) 500-8842
hello@visualsquare.com
2160 N Central Rd., Fort Lee, NJ 07024

This is a promotional email from Visual Square LLC. If you’d prefer not to receive further emails, simply reply “No thanks.”`);
  });

  it("says the same in HTML, with one image and two links to the same page", () => {
    const { html, text } = renderFirstEmail(sandra, GMAIL_IMAGE_SRC);
    const words = html
      .replace(/<br>|<\/p>/g, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    expect(words).toBe(text.replace(/https:\S+/, "").replace(/\s+/g, " ").trim());
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain('src="cid:att0"');
    expect(html).toContain('alt="Website design preview for S.G. Bookkeeping Services Inc."');
    expect(html.match(/href="https[^"]+"/g)).toEqual(
      Array(2).fill('href="https://visualsquare.com/proposals/sgbookkeeping-16676b?source=email"'),
    );
    expect(html).toContain("<b>$500. No upfront payment and no required monthly subscription.</b>");
    expect(html).toContain("<b>Jaemin Koo</b>");
    expect(html).toMatch(/font-weight:bold[^>]*>Explore all three website designs →/);
    expect(html).toContain('href="mailto:hello@visualsquare.com"');
    expect(html.match(/No thanks/g)).toHaveLength(1);
    expect(html).not.toMatch(/\.\.|pdf|hosting|maintenance|SEO|discount/i);
  });

  it("keeps firms apart when rendered one after another", () => {
    const [first, second, again] = [sandra, unnamed, sandra].map((firm) =>
      renderFirstEmail(firm, `https://img.test/${firm.slug}.jpg`),
    );
    const all = JSON.stringify(second);
    expect(second.greeting).toBe("Hello,");
    expect(all).not.toMatch(/Sandra|S\.G\.|sgbookkeeping/);
    expect(second.subject).toBe('Three new website designs for Oak & "Pine" <Law> Group');
    expect(second.html).toContain("Oak &amp; &quot;Pine&quot; &lt;Law&gt; Group");
    expect(second.html).not.toContain("<Law>");
    expect(again).toEqual(first);
  });

  it("adds the source once and keeps the rest of the address", () => {
    expect(withEmailSource("https://visualsquare.com/proposals/a-1?x=1&source=old#c")).toBe(
      "https://visualsquare.com/proposals/a-1?x=1&source=email#c",
    );
    const once = withEmailSource("https://visualsquare.com/proposals/a-1");
    expect(withEmailSource(once)).toBe(once);
  });

  it.each([
    ["Sandra", "Hi Sandra,"],
    ["Sandra Ginez", "Hi Sandra,"],
    ["Kin-Wah Tong, Diana J. Rea and Michael S. Bentley", "Hi Kin-Wah, Diana and Michael,"],
    ["Kevin M. Wetherell and Melissa M. Murray", "Hi Kevin and Melissa,"],
    ["R. Joseph Coryat", "Hi Joseph,"],
    ["John J. Tormey III", "Hi John,"],
    ["Jane Roe, Esq.", "Hi Jane,"],
    ["Dr. Ross", "Hi Dr. Ross,"],
    ["Dr. Gray and Dr. Skyler", "Hi Dr. Gray and Dr. Skyler,"],
    ["Mr. Kobyluch", "Hello,"],
    ["J. Scaturro", "Hello,"],
    ["Mr. Garrubbo and Mr. Capece", "Hello,"],
    ["McGovern Garry team", "Hello,"],
    ["Corner Counsel", "Hello,"],
    ["Hilton & Co", "Hello,"],
    ["MCM Custom Furniture", "Hello,"],
    ["  ", "Hello,"],
    [null, "Hello,"],
  ])("greets %s as %s", (name, greeting) => {
    expect(getGreeting(name)).toBe(greeting);
  });

  it("finds leftover placeholders", () => {
    const { subject, html, text } = renderFirstEmail(sandra, GMAIL_IMAGE_SRC);
    expect(hasPlaceholder(subject, html, text)).toBe(false);
    expect(hasPlaceholder("Hi {{first_name}},")).toBe(true);
    expect(hasPlaceholder("[DESIGN A PREVIEW IMAGE]")).toBe(true);
  });
});

describe("holding one firm's first email", () => {
  const holds = (
    values: Partial<FirstEmailCandidate> = {},
    assets: ProposalAssets | null = READY,
    others: FirstEmailCandidate[] = [],
  ) => {
    const item = candidate(values);
    return getFirstEmailHolds(item, [item, ...others], assets).join("\n");
  };

  it("lets a complete firm through, whatever is wrong with another one", () => {
    expect(holds()).toBe("");
    expect(
      holds({}, READY, [candidate({ id: "2", email: "b@example.test", declined: true })]),
    ).toBe("");
  });

  it.each([
    ["이메일 주소가 없습니다", { email: null }],
    ["형식이 잘못", { email: "a@b" }],
    ["회사명이 없습니다", { firm_name: " " }],
    ["아직 올리지 않았습니다", { slug: null }],
    ["이 업체(sgbookkeeping)의 것이 아닙니다", { slug: "townley-08538d" }],
    ["페이지를 내린", { page_down_at: "2026-12-26T00:00:00Z" }],
    ["이미 1차 메일을 보냈습니다", { first_sent_at: "2026-12-26T00:00:00Z" }],
    ["이미 답장이 온", { last_reply_at: "2026-12-26T00:00:00Z" }],
    ["수신을 거절한", { declined: true }],
    ["이미 결과", { outcome: "lost" as const }],
  ])("holds: %s", (reason, values) => {
    expect(holds(values)).toContain(reason);
  });

  it("holds an address that another firm also uses, and says so when it declined", () => {
    const other = candidate({ id: "2", firm_name: "Other", email: "SANDRA@example.test", declined: true });
    const reasons = holds({}, READY, [other]);
    expect(reasons).toContain("같습니다: Other");
    expect(reasons).toContain("수신을 거절한");
  });

  it("holds when a page, the image or a design is missing or cannot be read", () => {
    expect(holds({}, null)).toContain("확인하지 못했습니다");
    expect(holds({}, { ...READY, namesFirm: false })).toContain("이 회사명이 없습니다");
    expect(holds({}, { ...READY, images: { ...READY.images, a: false } })).toContain("Design A 미리보기");
    expect(
      holds({}, { ...READY, designs: { a: true, b: false, c: false } }),
    ).toContain("준비되지 않은 디자인이 있습니다: B, C");
  });
});
