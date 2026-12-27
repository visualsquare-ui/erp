import type { SupabaseClient } from "@supabase/supabase-js";

import {
  EMPTY_OUTREACH_STATS,
  type OutreachProposalRow,
  type OutreachStats,
} from "@/lib/outreach";
import {
  designImageUrl,
  designPageUrl,
  getFirstEmailHolds,
  hasPlaceholder,
  proposalPageUrl,
  renderFirstEmail,
  type FirstEmailCandidate,
  type ProposalAssets,
} from "@/lib/outreach-email";

const decode = (html: string) =>
  html
    .replace(/&#(?:39|x27);|&apos;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
const plain = (value: string) =>
  decode(value).replace(/[‘’]/g, "'").replace(/\s+/g, " ");

/** Reads the public pages without running their scripts, so no visit is recorded. */
export async function readProposalAssets(
  slug: string,
  firmName: string,
): Promise<ProposalAssets | null> {
  const open = (url: string, method = "HEAD") =>
    fetch(url, { method, cache: "no-store", signal: AbortSignal.timeout(8000) });

  try {
    const [page, image, a, b, c] = await Promise.all([
      open(proposalPageUrl(slug), "GET"),
      open(designImageUrl(slug)),
      open(designPageUrl(slug, "a")),
      open(designPageUrl(slug, "b")),
      open(designPageUrl(slug, "c")),
    ]);
    return {
      namesFirm:
        page.ok && plain(await page.text()).includes(plain(firmName).trim()),
      image:
        image.ok &&
        (image.headers.get("content-type") ?? "").startsWith("image/"),
      designs: { a: a.ok, b: b.ok, c: c.ok },
    };
  } catch {
    return null;
  }
}

/**
 * One firm's first email with the reasons to hold it. Reads only: a preview or a
 * draft leaves no trace in the send history.
 */
export async function getFirstEmail(
  supabase: SupabaseClient,
  key: { id: string } | { slug: string },
  imageSrc: (slug: string) => string,
) {
  const [proposals, stats, declines] = await Promise.all([
    supabase.from("outreach_proposals").select("*"),
    supabase.from("outreach_proposal_stats").select("*"),
    // The stats keep only the latest answer. One "No thanks" is enough here.
    supabase.from("outreach_events").select("proposal_id").eq("declined", true),
  ]);
  const error = proposals.error ?? stats.error ?? declines.error;
  if (error) throw new Error(`1차 메일 자료 조회 실패: ${error.message}`);

  const statsById = new Map(
    (stats.data as (OutreachStats & { proposal_id: string })[]).map((row) => [
      row.proposal_id,
      row,
    ]),
  );
  const declined = new Set(
    (declines.data as { proposal_id: string }[]).map((row) => row.proposal_id),
  );
  const all = (proposals.data as OutreachProposalRow[]).map(
    (row): FirstEmailCandidate => ({
      ...EMPTY_OUTREACH_STATS,
      ...statsById.get(row.id),
      ...row,
      declined: declined.has(row.id),
    }),
  );
  const item = all.find((row) =>
    "id" in key ? row.id === key.id : row.slug === key.slug,
  );
  if (!item) return null;

  const holds = getFirstEmailHolds(
    item,
    all,
    item.slug ? await readProposalAssets(item.slug, item.firm_name) : null,
  );
  const email = item.slug
    ? renderFirstEmail({ ...item, slug: item.slug }, imageSrc(item.slug))
    : null;
  if (email && hasPlaceholder(email.subject, email.html, email.text))
    holds.push("메일에 채워지지 않은 자리표시가 남아 있습니다.");

  return { item, holds, email };
}
