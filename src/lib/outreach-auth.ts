import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/** Server-to-server calls of the proposal tools share one secret. */
export function rejectUnauthorized(request: Request) {
  const secret = process.env.OUTREACH_SYNC_SECRET;

  if (!secret) {
    return NextResponse.json(
      { error: "OUTREACH_SYNC_SECRET is not configured." },
      { status: 500 },
    );
  }

  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get("authorization") ?? "");

  return expected.length === received.length &&
    timingSafeEqual(expected, received)
    ? null
    : NextResponse.json({ error: "Unauthorized." }, { status: 401 });
}
