import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/outreach/first-email/route";
import { getFirstEmail, readProposalAssets } from "@/lib/outreach-email-server";
import { createServiceClient } from "@/lib/supabase/service";

vi.mock("@/lib/supabase/service", () => ({ createServiceClient: vi.fn() }));

const firm = (id: string, code: string, values: object = {}) => ({
  id,
  code,
  slug: `${code}-aaaaaa`,
  firm_name: `${code} Inc.`,
  contact_name: null,
  city: "Fort Lee, NJ",
  email: `${code}@example.test`,
  outcome: null,
  page_down_at: null,
  ...values,
});
/** Reads only: anything but select() is missing here and would throw. */
const database = (tables: Record<string, unknown[]>) =>
  ({
    from: (table: string) => ({
      select: () => {
        const result = { data: tables[table] ?? [], error: null };
        return Object.assign(Promise.resolve(result), { eq: async () => result, is: async () => result });
      },
    }),
  }) as never;
const three = {
  outreach_proposals: [
    firm("1", "alpha", { firm_name: "S.G. O'Hara & Co", contact_name: "Sandra Ginez" }),
    firm("2", "beta"),
    firm("3", "gamma"),
  ],
  outreach_proposal_stats: [{ proposal_id: "3", first_sent_at: "2026-12-26T00:00:00Z" }],
  outreach_events: [{ proposal_id: "2" }],
};
const image = (slug: string) => `https://img.test/${slug}`;

const web = vi.fn(async (input: string, init: RequestInit) => {
  const slug = input.match(/proposals\/([^/]+)/)![1];
  const name = { "alpha-aaaaaa": "S.G. O&#39;Hara &amp; Co", "beta-aaaaaa": "beta Inc." }[slug];
  if (init.method === "GET") return new Response(`<title>${name ?? ""}</title>`);
  return new Response(null, {
    headers: { "content-type": input.endsWith(".webp") ? "image/webp" : "text/html" },
  });
});

beforeEach(() => {
  web.mockClear();
  vi.stubGlobal("fetch", web);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("getFirstEmail", () => {
  it("prepares each firm from its own data and holds only the ones with a reason", async () => {
    const db = database(three);
    const [alpha, beta, gamma] = await Promise.all(
      ["1", "2", "3"].map((id) => getFirstEmail(db, { id }, image)),
    );
    expect(alpha!.holds).toEqual([]);
    expect(alpha!.email!.html).toContain("https://img.test/alpha-aaaaaa");
    expect(alpha!.email!.html).toContain("proposals/alpha-aaaaaa?source=email");
    expect(JSON.stringify(alpha!.email)).not.toMatch(/beta|gamma/);
    expect(beta!.holds).toEqual(["수신을 거절한 주소입니다."]);
    expect(gamma!.holds.join()).toContain("이미 1차 메일을 보냈습니다");
    expect(await getFirstEmail(db, { id: "9" }, image)).toBeNull();
  });

  it("does not trust a page that is down or does not answer", async () => {
    web.mockImplementationOnce(async () => new Response("", { status: 404 }));
    expect((await readProposalAssets("alpha-aaaaaa", "beta Inc."))?.namesFirm).toBe(false);
    web.mockRejectedValueOnce(new Error("timeout"));
    expect(await readProposalAssets("alpha-aaaaaa", "beta Inc.")).toBeNull();
  });
});

describe("first email API", () => {
  const call = (slug: string, secret = "right") =>
    GET(
      new Request(`https://erp.test/api/outreach/first-email?slug=${slug}`, {
        headers: { authorization: `Bearer ${secret}` },
      }),
    );

  it("needs the secret, and gives no text for a firm on hold", async () => {
    vi.mocked(createServiceClient).mockReturnValue(database(three));
    vi.stubEnv("OUTREACH_SYNC_SECRET", "right");
    expect((await call("alpha-aaaaaa", "wrong")).status).toBe(401);
    expect((await call("nobody")).status).toBe(404);

    const ready = await (await call("alpha-aaaaaa")).json();
    expect(ready.email.to).toBe("alpha@example.test");
    expect(ready.email.html).toContain('src="cid:att0"');
    const held = await (await call("beta-aaaaaa")).json();
    expect(held).toMatchObject({ email: null, holds: ["수신을 거절한 주소입니다."] });
  });
});
