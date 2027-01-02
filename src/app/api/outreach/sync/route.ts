import { NextResponse } from "next/server";

import {
  asksToStop,
  isClearRefusal,
  parseIncomingMessage,
  parseRegistration,
  toOutreachEvent,
} from "@/lib/outreach";
import { rejectUnauthorized } from "@/lib/outreach-auth";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_ITEMS = 500;

function fail(label: string, error: { code?: string; message: string }) {
  console.error(label, { code: error.code, message: error.message });
  return NextResponse.json({ error: label }, { status: 500 });
}

/** The Gmail script asks which offices to look for, so other mail stays in Gmail. */
export async function GET(request: Request) {
  const rejected = rejectUnauthorized(request);
  if (rejected) return rejected;

  const { data, error } = await createServiceClient()
    .from("outreach_proposals")
    .select("slug, email, firm_name, website")
    .not("slug", "is", null);

  if (error) return fail("Outreach list failed.", error);
  return NextResponse.json({ proposals: data });
}

export async function POST(request: Request) {
  const rejected = rejectUnauthorized(request);
  if (rejected) return rejected;

  const body = (await request.json().catch(() => null)) as {
    proposals?: unknown;
    messages?: unknown;
  } | null;
  const list = (value: unknown) =>
    Array.isArray(value) ? value.slice(0, MAX_ITEMS) : [];
  const registrations = list(body?.proposals)
    .map(parseRegistration)
    .filter((item) => item !== null);
  const messages = list(body?.messages)
    .map(parseIncomingMessage)
    .filter((item) => item !== null);
  const supabase = createServiceClient();

  if (registrations.length > 0) {
    // Outcome, memo and potential score are not in the payload, so staff decisions survive.
    const { error } = await supabase
      .from("outreach_proposals")
      .upsert(registrations, { onConflict: "code" });
    if (error) return fail("Outreach registration failed.", error);
  }

  let recorded = 0;
  if (messages.length > 0) {
    const { data, error } = await supabase
      .from("outreach_proposals")
      .select("id, slug")
      .in("slug", [...new Set(messages.map((message) => message.slug))]);
    if (error) return fail("Outreach lookup failed.", error);

    const idBySlug = new Map(data.map((row) => [row.slug, row.id]));
    const events = messages.flatMap((message) => {
      const event = toOutreachEvent(message);
      const proposalId = idBySlug.get(message.slug);
      return event && proposalId ? [{ ...event, proposal_id: proposalId }] : [];
    });

    if (events.length > 0) {
      const { data: inserted, error: eventError } = await supabase
        .from("outreach_events")
        .upsert(events, { onConflict: "source_id", ignoreDuplicates: true })
        .select("proposal_id, declined, snippet");
      if (eventError) return fail("Outreach events failed.", eventError);
      recorded = inserted.length;

      // Only a newly recorded refusal closes a firm. Later syncs skip it, so
      // staff can set the firm back to "진행 중" and it stays there.
      const refused = inserted
        .filter((event) => event.declined && isClearRefusal(event.snippet ?? ""))
        .map((event) => event.proposal_id);
      if (refused.length > 0) {
        const { error: outcomeError } = await supabase
          .from("outreach_proposals")
          .update({ outcome: "lost", outcome_at: new Date().toISOString() })
          .in("id", refused)
          .or("outcome.is.null,outcome.eq.on_hold");
        // The mail itself is recorded; the board still shows "거절로 보임, 확인".
        if (outcomeError)
          console.error("Outreach refusal filing failed.", {
            code: outcomeError.code,
            message: outcomeError.message,
          });
      }

      // "Unsubscribe" and "stop emailing" end every channel, not only this proposal.
      const stopped = [
        ...new Set(
          inserted
            .filter((event) => event.declined && asksToStop(event.snippet ?? ""))
            .map((event) => event.proposal_id),
        ),
      ];
      if (stopped.length > 0) {
        const { data: firms, error: firmError } = await supabase
          .from("outreach_proposals")
          .select("id, firm_name, email, website")
          .in("id", stopped);
        if (firmError) return fail("Outreach block lookup failed.", firmError);
        for (const { id, ...firm } of firms) {
          const { error: blockError } = await supabase.from("outreach_blocks").insert({
            ...firm,
            proposal_id: id,
            reason: "고객이 연락 중단을 요청한 답장",
            created_by: "자동",
          });
          // 23505: already on the list.
          if (blockError && blockError.code !== "23505")
            return fail("Outreach block failed.", blockError);
        }
      }
    }
  }

  return NextResponse.json({
    ok: true,
    registered: registrations.length,
    recorded,
  });
}
