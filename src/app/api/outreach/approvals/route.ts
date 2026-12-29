import { NextResponse } from "next/server";

import { getSendApproval } from "@/lib/outreach";
import { isSendKind, readApprovals } from "@/lib/outreach-approvals";
import { rejectUnauthorized } from "@/lib/outreach-auth";
import { readOutreachItems } from "@/lib/outreach-items";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** What has been approved, for the tools that build pages and prepare mail. Reads only. */
export async function GET(request: Request) {
  const rejected = rejectUnauthorized(request);
  if (rejected) return rejected;

  const { items, error } = await readOutreachItems(createServiceClient());
  if (error) {
    console.error("Approval list failed.", { message: error.message });
    return NextResponse.json({ error: "Approval list failed." }, { status: 500 });
  }

  const { today, designs, sends } = readApprovals(items);
  return NextResponse.json({
    today,
    build: designs
      .filter(({ state }) => state === "approved")
      .map(({ code, firm }) => ({ code, firm })),
    changes: designs
      .filter(({ state }) => state === "changes")
      .map(({ code, firm, approval }) => ({ code, firm, note: approval?.note ?? null })),
    // Only what may go out today and is not in Gmail yet. The rest is checked again on its own day.
    send: sends
      .filter(({ approval, scheduled, holds, due }) => approval && !scheduled && holds.length === 0 && (due ?? today) <= today)
      .map(({ code, slug, firm, kind, to, approval }) => ({
        code,
        slug,
        firm,
        kind,
        to,
        approved_at: approval!.decided_at,
      })),
  });
}

/** Notes that an approved email is now scheduled in Gmail. It schedules nothing itself. */
export async function POST(request: Request) {
  const rejected = rejectUnauthorized(request);
  if (rejected) return rejected;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const slug = typeof body?.slug === "string" ? body.slug : "";
  const kind = typeof body?.kind === "string" ? body.kind : "";
  const when = Date.parse(typeof body?.scheduled_for === "string" ? body.scheduled_for : "");
  if (!slug || !isSendKind(kind) || Number.isNaN(when))
    return NextResponse.json({ error: "Invalid schedule." }, { status: 400 });

  const supabase = createServiceClient();
  const { items, error } = await readOutreachItems(supabase);
  if (error) {
    console.error("Schedule note failed.", { message: error.message });
    return NextResponse.json({ error: "Schedule note failed." }, { status: 500 });
  }
  const item = items.find((row) => row.slug === slug);
  const approval = item ? getSendApproval(item, kind) : null;
  if (!approval)
    return NextResponse.json({ error: "Not approved." }, { status: 409 });

  const { error: saveError } = await supabase
    .from("outreach_approvals")
    .update({ scheduled_for: new Date(when).toISOString() })
    .eq("id", approval.id);
  if (saveError) {
    console.error("Schedule note failed.", { message: saveError.message });
    return NextResponse.json({ error: "Schedule note failed." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
