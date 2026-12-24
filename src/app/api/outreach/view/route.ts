import { parseVisitReport } from "@/lib/outreach-visits";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const done = () => new Response(null, { status: 204 });

/**
 * Public: proposal pages report a visit with sendBeacon, and again while they
 * stay open (visualsquare-site public/proposal-visit.js). The database only lets
 * a report grow its own row and caps new rows. No IP, name or email is stored.
 */
export async function POST(request: Request) {
  const text = await request.text();
  if (
    text.length > 800 ||
    /bot|crawl|spider|preview|scan|headless/i.test(
      request.headers.get("user-agent") ?? "bot",
    )
  )
    return done();

  let report: ReturnType<typeof parseVisitReport> = null;
  try {
    report = parseVisitReport(JSON.parse(text));
  } catch {
    return done();
  }
  if (!report) return done();

  const { error } = await createServiceClient().rpc(
    "record_outreach_visit",
    report,
  );
  if (error) console.error("Outreach view failed", { code: error.code });

  return done();
}
