import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PAGES = new Set(["proposal", "a", "b", "c"]);
const done = () => new Response(null, { status: 204 });

/**
 * Public: proposal pages report a visit with sendBeacon. One row per page and
 * hour, so reloads and abuse cannot inflate the log. No visitor data is stored.
 */
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 200) return done();

  let slug: unknown;
  let page: unknown;
  try {
    ({ slug, page } = JSON.parse(text) as { slug: unknown; page: unknown });
  } catch {
    return done();
  }

  if (
    typeof slug !== "string" ||
    !/^[a-z0-9-]{1,80}$/.test(slug) ||
    typeof page !== "string" ||
    !PAGES.has(page) ||
    /bot|crawl|spider|preview|scan|headless/i.test(
      request.headers.get("user-agent") ?? "bot",
    )
  )
    return done();

  const supabase = createServiceClient();
  const { data: proposal } = await supabase
    .from("outreach_proposals")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();
  if (!proposal) return done();

  const now = new Date().toISOString();
  const { error } = await supabase.from("outreach_events").upsert(
    {
      proposal_id: proposal.id,
      kind: "view",
      page,
      occurred_at: now,
      source_id: `view:${slug}:${page}:${now.slice(0, 13)}`,
    },
    { onConflict: "source_id", ignoreDuplicates: true },
  );
  if (error) console.error("Outreach view failed", { code: error.code });

  return done();
}
