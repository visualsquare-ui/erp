import { NextResponse } from "next/server";

import { rejectUnauthorized } from "@/lib/outreach-auth";
import {
  designImageUrl,
  FIRST_EMAIL_VERSION,
  GMAIL_IMAGE_SRC,
} from "@/lib/outreach-email";
import { getFirstEmail } from "@/lib/outreach-email-server";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The first email of one firm, ready for a Gmail draft. It sends and stores
 * nothing. A firm on hold gets the reasons and no email text.
 */
export async function GET(request: Request) {
  const rejected = rejectUnauthorized(request);
  if (rejected) return rejected;

  const slug = new URL(request.url).searchParams.get("slug") ?? "";
  const result = await getFirstEmail(
    createServiceClient(),
    { slug },
    () => GMAIL_IMAGE_SRC,
  );
  if (!result?.email)
    return NextResponse.json({ error: "Unknown proposal." }, { status: 404 });

  const { item, holds, email } = result;
  return NextResponse.json({
    version: FIRST_EMAIL_VERSION,
    code: item.code,
    slug,
    firm_name: item.firm_name,
    holds,
    email:
      holds.length > 0
        ? null
        : { ...email, to: item.email!.trim(), image: designImageUrl(slug) },
  });
}
