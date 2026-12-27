import { NextResponse } from "next/server";

import { newYorkDate } from "@/lib/business-days";
import { getFollowUp } from "@/lib/outreach";
import { rejectUnauthorized } from "@/lib/outreach-auth";
import { designImageUrl, GMAIL_IMAGE_SRC } from "@/lib/outreach-email";
import { getSecondEmail } from "@/lib/outreach-email-server";
import { readOutreachItems } from "@/lib/outreach-items";
import { SECOND_EMAIL_VERSION } from "@/lib/outreach-second-email";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Without a slug: the firms whose second email is due today. With one: that firm's
 * email for a Gmail draft, or the reasons to hold it. It sends and stores nothing.
 */
export async function GET(request: Request) {
  const rejected = rejectUnauthorized(request);
  if (rejected) return rejected;

  const supabase = createServiceClient();
  const slug = new URL(request.url).searchParams.get("slug");
  if (!slug) {
    const { items, error } = await readOutreachItems(supabase);
    if (error) {
      console.error("Second email list failed.", { message: error.message });
      return NextResponse.json({ error: "Second email list failed." }, { status: 500 });
    }
    const today = newYorkDate(new Date());
    return NextResponse.json({
      today,
      due: items
        .flatMap((item) => {
          const followUp = getFollowUp(item);
          return item.slug && followUp && followUp.due <= today
            ? [{ code: item.code, slug: item.slug, firm_name: item.firm_name, ...followUp }]
            : [];
        })
        // Those who looked come first, then the ones that have waited longest.
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.due.localeCompare(b.due)),
    });
  }

  const result = await getSecondEmail(supabase, { slug }, () => GMAIL_IMAGE_SRC);
  if (!result) return NextResponse.json({ error: "Unknown proposal." }, { status: 404 });

  const { item, holds, followUp, email, design, replyTo } = result;
  return NextResponse.json({
    version: SECOND_EMAIL_VERSION,
    code: item.code,
    slug,
    firm_name: item.firm_name,
    kind: followUp?.kind ?? null,
    due: followUp?.due ?? null,
    holds,
    email:
      holds.length > 0 || !email
        ? null
        : {
            ...email,
            to: item.email!.trim(),
            replyTo,
            design,
            image: design ? designImageUrl(slug, design) : null,
          },
  });
}
