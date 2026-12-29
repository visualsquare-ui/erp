import type { SupabaseClient } from "@supabase/supabase-js";

import { newYorkDate } from "@/lib/business-days";
import {
  EMPTY_OUTREACH_STATS,
  findBlock,
  getFollowUp,
  getOutreachStage,
  type OutreachBlockRow,
  type OutreachProposalRow,
  type OutreachStats,
} from "@/lib/outreach";
import {
  designImageUrl,
  designPageUrl,
  getEmailHolds,
  getFirstEmailHolds,
  hasPlaceholder,
  proposalPageUrl,
  getPageDesigns,
  renderFirstEmail,
  type Design,
  type FirstEmailCandidate,
  type ProposalAssets,
} from "@/lib/outreach-email";
import { readOutreachItems } from "@/lib/outreach-items";
import { getUnseenDesign, renderSecondEmail } from "@/lib/outreach-second-email";

const decode = (html: string) =>
  html
    .replace(/&#(?:39|x27);|&apos;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
const plain = (value: string) =>
  decode(value).replace(/[‘’]/g, "'").replace(/\s+/g, " ");

const isImage = (response: Response) =>
  response.ok && (response.headers.get("content-type") ?? "").startsWith("image/");

/** The designs in the order of the page, with what the page says about each. */
export const readOptions = (html: string): ProposalAssets["options"] =>
  html
    .split('<h3 id="h-')
    .slice(1)
    .flatMap((part) => {
      const what = part.match(/<p class="what">([\s\S]*?)<\/p>/)?.[1];
      return /^[abc]"/.test(part) && what
        ? [
            {
              design: part[0] as Design,
              what: decode(what.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim(),
            },
          ]
        : [];
    });

/** Reads the public pages without running their scripts, so no visit is recorded. */
export async function readProposalAssets(
  slug: string,
  firmName: string,
): Promise<ProposalAssets | null> {
  const open = (url: string, method = "HEAD") =>
    fetch(url, { method, cache: "no-store", signal: AbortSignal.timeout(8000) });

  try {
    const [page, imageA, imageB, imageC, a, b, c] = await Promise.all([
      open(proposalPageUrl(slug), "GET"),
      open(designImageUrl(slug, "a")),
      open(designImageUrl(slug, "b")),
      open(designImageUrl(slug, "c")),
      open(designPageUrl(slug, "a")),
      open(designPageUrl(slug, "b")),
      open(designPageUrl(slug, "c")),
    ]);
    const html = await page.text();
    return {
      namesFirm: page.ok && plain(html).includes(plain(firmName).trim()),
      images: { a: isImage(imageA), b: isImage(imageB), c: isImage(imageC) },
      options: page.ok ? readOptions(html) : [],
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
  const [proposals, stats, declines, blocks] = await Promise.all([
    supabase.from("outreach_proposals").select("*"),
    supabase.from("outreach_proposal_stats").select("*"),
    // The stats keep only the latest answer. One "No thanks" is enough here.
    supabase.from("outreach_events").select("proposal_id").eq("declined", true),
    supabase.from("outreach_blocks").select("*").is("released_at", null),
  ]);
  const error = proposals.error ?? stats.error ?? declines.error ?? blocks.error;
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
      block: findBlock(row, blocks.data as OutreachBlockRow[]),
    }),
  );
  const item = all.find((row) =>
    "id" in key ? row.id === key.id : row.slug === key.slug,
  );
  if (!item) return null;

  const assets = item.slug ? await readProposalAssets(item.slug, item.firm_name) : null;
  const holds = getFirstEmailHolds(item, all, assets);
  const email = item.slug
    ? renderFirstEmail(
        { ...item, slug: item.slug },
        imageSrc(item.slug),
        getPageDesigns(assets),
      )
    : null;
  if (email && hasPlaceholder(email.subject, email.html, email.text))
    holds.push("메일에 채워지지 않은 자리표시가 남아 있습니다.");

  return { item, holds, email };
}

const HISTORY = {
  making: "제안서를 아직 올리지 않은 업체입니다.",
  ready: "1차 메일을 아직 보내지 않았습니다.",
  replied: "답장이 온 업체입니다. 정해진 메일 대신 직접 답해 주세요.",
  bounced: "1차 메일이 반송됐습니다. 주소부터 확인해 주세요.",
} as const;

/**
 * One firm's second email. Whether they looked is read at this moment, so it is
 * prepared on the day it goes out and never earlier.
 */
export async function getSecondEmail(
  supabase: SupabaseClient,
  key: { id: string } | { slug: string },
  imageSrc: (slug: string, design: Design) => string,
  now = new Date(),
) {
  const [read, declines] = await Promise.all([
    readOutreachItems(supabase),
    supabase.from("outreach_events").select("proposal_id").eq("declined", true),
  ]);
  const error = read.error ?? declines.error;
  if (error) throw new Error(`2차 메일 자료 조회 실패: ${error.message}`);

  const declined = new Set(
    (declines.data as { proposal_id: string }[]).map((row) => row.proposal_id),
  );
  const all = read.items.map((row) => ({ ...row, declined: declined.has(row.id) }));
  const item = all.find((row) =>
    "id" in key ? row.id === key.id : row.slug === key.slug,
  );
  if (!item) return null;

  const [assets, sent] = await Promise.all([
    item.slug ? readProposalAssets(item.slug, item.firm_name) : null,
    supabase
      .from("outreach_events")
      .select("source_id")
      .eq("proposal_id", item.id)
      .eq("kind", "sent")
      .order("occurred_at", { ascending: false })
      .limit(1),
  ]);
  if (sent.error) throw new Error(`1차 메일 기록 조회 실패: ${sent.error.message}`);

  const stage = getOutreachStage(item);
  const followUp = getFollowUp(item);
  const unseen = getUnseenDesign(assets);
  const messageId =
    (sent.data as { source_id: string | null }[])[0]?.source_id?.match(/^gmail:(\w+)$/)?.[1] ??
    null;

  const history: string[] = [];
  if (stage in HISTORY) history.push(HISTORY[stage as keyof typeof HISTORY]);
  else if (item.sent_count >= 2) history.push("이미 두 번 보낸 업체입니다.");
  else if (item.reading.clicks.includes("decline"))
    history.push("제안서에서 거절 단추를 누른 업체입니다.");
  else if (followUp && followUp.due > newYorkDate(now))
    history.push(
      `아직 보낼 날이 아닙니다. ${followUp.due}부터 보낼 수 있고, 그날 아침에 다시 확인합니다.`,
    );
  if (followUp?.kind === "a" && !messageId)
    history.push("답장을 이어 쓸 1차 메일을 찾지 못했습니다.");
  if (followUp?.kind === "b" && assets && !unseen)
    history.push("제안서 페이지에서 디자인 설명을 읽지 못했습니다.");

  const holds = getEmailHolds(item, all, assets, history, unseen?.design ?? "b");
  const email =
    item.slug && followUp && (followUp.kind === "a" || unseen)
      ? renderSecondEmail(
          followUp.kind,
          { ...item, slug: item.slug },
          { what: unseen?.what ?? "" },
          unseen ? imageSrc(item.slug, unseen.design) : "",
          getPageDesigns(assets),
        )
      : null;
  if (email && hasPlaceholder(email.subject ?? "", email.html, email.text))
    holds.push("메일에 채워지지 않은 자리표시가 남아 있습니다.");

  return {
    item,
    holds,
    followUp,
    email,
    design: followUp?.kind === "b" ? (unseen?.design ?? null) : null,
    replyTo: followUp?.kind === "a" ? messageId : null,
  };
}
