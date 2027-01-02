import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceClient } from "@/lib/supabase/service";
import { GET, POST } from "./sync/route";
import { POST as view } from "./view/route";

vi.mock("@/lib/supabase/service", () => ({ createServiceClient: vi.fn() }));
const mocked = vi.mocked(createServiceClient);

const call = (secret?: string, body?: unknown) =>
  new Request("https://erp.visualsquare.com/api/outreach/sync", {
    method: body ? "POST" : "GET",
    headers: secret ? { authorization: `Bearer ${secret}` } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
const visit = (body: unknown, agent = "Mozilla/5.0 Safari") =>
  new Request("https://erp.visualsquare.com/api/outreach/view", {
    method: "POST",
    headers: { "user-agent": agent },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("outreach sync", () => {
  it("fails closed without a secret or with a wrong one", async () => {
    expect((await GET(call("x"))).status).toBe(500);
    vi.stubEnv("OUTREACH_SYNC_SECRET", "right");
    expect((await GET(call("wrong"))).status).toBe(401);
    expect((await POST(call(undefined, {}))).status).toBe(401);
    expect(mocked).not.toHaveBeenCalled();
  });

  it("records known offices only and never sends an outcome or a score", async () => {
    vi.stubEnv("OUTREACH_SYNC_SECRET", "right");
    const upsert = vi.fn((rows: unknown[]) =>
      Object.assign(Promise.resolve({ error: null }), {
        select: async () => ({ data: rows, error: null }),
      }),
    );
    const from = vi.fn(() => ({
      upsert,
      select: () => ({
        in: async () => ({ data: [{ id: "p1", slug: "a-1" }], error: null }),
      }),
    }));
    mocked.mockReturnValue({ from } as never);
    const at = "2026-12-23T01:51:00Z";
    const response = await POST(
      call("right", {
        proposals: [{ code: "a", slug: "a-1", firm_name: "A", outcome: "won", potential_score: 1 }],
        messages: [
          { slug: "a-1", messageId: "m1", at, direction: "out" },
          { slug: "zzz", messageId: "m2", at, direction: "out" },
        ],
      }),
    );

    expect(await response.json()).toEqual({ ok: true, registered: 1, recorded: 1 });
    expect(upsert.mock.calls[0][0][0]).not.toHaveProperty("outcome");
    expect(upsert.mock.calls[0][0][0]).not.toHaveProperty("potential_score");
    expect(upsert.mock.calls[1][0]).toEqual([
      expect.objectContaining({ proposal_id: "p1", kind: "sent", source_id: "gmail:m1" }),
    ]);
  });
});

describe("a refusal in the mail", () => {
  const post = async (text: string, isNew = true) => {
    vi.stubEnv("OUTREACH_SYNC_SECRET", "right");
    const or = vi.fn(async () => ({ error: null }));
    const inIds = vi.fn(() => ({ or }));
    const update = vi.fn(() => ({ in: inIds }));
    const insert = vi.fn(async () => ({ error: null }));
    mocked.mockReturnValue({
      from: () => ({
        update,
        insert,
        upsert: (rows: unknown[]) => ({
          select: async () => ({ data: isNew ? rows : [], error: null }),
        }),
        select: () => ({
          in: async () => ({ data: [{ id: "p1", slug: "a-1" }], error: null }),
        }),
      }),
    } as never);
    await POST(
      call("right", {
        messages: [
          { slug: "a-1", messageId: "m1", at: "2026-12-28T22:18:13Z", direction: "in", from: "a@b.com", subject: "Re: Three", text },
        ],
      }),
    );
    return { update, inIds, or, insert };
  };

  it("closes the firm, but not one already won or lost", async () => {
    const { update, inIds, or } = await post("Not interested.");
    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome: "lost" }),
    );
    expect(inIds).toHaveBeenCalledWith("id", ["p1"]);
    expect(or).toHaveBeenCalledWith("outcome.is.null,outcome.eq.on_hold");
  });

  it("blocks every channel only when they ask not to be contacted", async () => {
    expect((await post("Not interested.")).insert).not.toHaveBeenCalled();
    for (const words of ["Unsubscribe", "Please stop emailing me.", "Do not contact us again."])
      expect((await post(words)).insert).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ proposal_id: "p1", created_by: "자동" }),
      );
    // Long or mixed answers are read by a person first.
    expect(
      (await post("Interesting, but please don't email this address, use mine instead.")).insert,
    ).not.toHaveBeenCalled();
  });

  it("leaves other answers and mail it has seen before alone", async () => {
    expect((await post("Tell me more.")).update).not.toHaveBeenCalled();
    expect((await post("Not interested.", false)).update).not.toHaveBeenCalled();
  });
});

describe("outreach view", () => {
  it("ignores bots, unknown pages and broken input", async () => {
    for (const request of [
      visit({ slug: "a-1", page: "proposal" }, "Googlebot"),
      visit({ slug: "a-1", page: "x" }),
      visit("nope"),
      visit(null),
    ])
      expect((await view(request)).status).toBe(204);
    expect(mocked).not.toHaveBeenCalled();
  });

  it("passes a report on once and never the visitor's address", async () => {
    const rpc = vi.fn(async () => ({ error: null }));
    mocked.mockReturnValue({ rpc } as never);
    expect((await view(visit({ slug: "a-1", page: "a", seconds: 12 }))).status).toBe(204);
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      "record_outreach_visit",
      expect.objectContaining({ p_slug: "a-1", p_page: "a", p_active_seconds: 12 }),
    );
  });
});
