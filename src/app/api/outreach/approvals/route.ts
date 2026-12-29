import { NextResponse } from "next/server";

import { readApprovals } from "@/lib/outreach-approvals";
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
    // Only what may go out today. The rest is checked again on its own day.
    send: sends
      .filter(({ approval, holds, due }) => approval && holds.length === 0 && (due ?? today) <= today)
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
