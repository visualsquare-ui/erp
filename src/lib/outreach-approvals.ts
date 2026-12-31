import { addBusinessDays, newYorkDate } from "@/lib/business-days";
import {
  getFollowUp,
  getOutreachStage,
  getScheduledSend,
  getSendApproval,
  type ApprovalKind,
  type OutreachApprovalRow,
  type OutreachItem,
} from "@/lib/outreach";
import { getRecordHolds } from "@/lib/outreach-email";
import { isGift } from "@/lib/outreach-gifts";

/**
 * The two approvals before a proposal goes out. First the designs, then each email.
 * An approval sends and schedules nothing: it only puts the firm on the next list.
 */
export type SendKind = Exclude<ApprovalKind, "design">;
export const SEND_KINDS: Record<SendKind, string> = {
  first: "1차 메일",
  second_a: "2차 메일, 본 고객",
  second_b: "2차 메일, 안 본 고객",
};
export const isSendKind = (value: string): value is SendKind =>
  Object.hasOwn(SEND_KINDS, value);

/** Second emails may be approved this many working days before they are due. */
export const APPROVE_AHEAD_DAYS = 3;

export type DesignState = "waiting" | "changes" | "approved";

/** Null means there are no designs to approve now. */
export function getDesignState(
  item: OutreachItem,
): { state: DesignState; approval: OutreachApprovalRow | null } | null {
  if (item.slug || item.outcome || item.block || !item.review_designs?.length)
    return null;
  const approval = item.approvals.find((row) => row.kind === "design") ?? null;
  if (!approval) return { state: "waiting", approval };
  if (approval.decision === "approved") return { state: "approved", approval };
  // Designs uploaded after the request are the corrected ones.
  const corrected =
    Date.parse(item.review_uploaded_at ?? "") > Date.parse(approval.decided_at);
  return { state: corrected ? "waiting" : "changes", approval };
}

export type SendEntry = {
  kind: SendKind;
  /** New York date. Null for a first email, which may go out any day. */
  due: string | null;
  approval: OutreachApprovalRow | null;
  /** An email to this firm already waiting in Gmail. */
  scheduled: OutreachApprovalRow | null;
  /** Approved as the other second email, before they looked at the designs. */
  changed: boolean;
};

/** The one email this firm could get next. Null when nothing may be sent soon. */
export function getSendEntry(item: OutreachItem, now = new Date()): SendEntry | null {
  if (isGift(item)) return null;
  const scheduled = getScheduledSend(item);
  if (getOutreachStage(item) === "ready")
    return item.email
      ? {
          kind: "first",
          due: null,
          approval: getSendApproval(item, "first"),
          scheduled,
          changed: false,
        }
      : null;
  const followUp = getFollowUp(item);
  if (
    !followUp ||
    (!scheduled &&
      followUp.due > addBusinessDays(newYorkDate(now), APPROVE_AHEAD_DAYS))
  )
    return null;
  const approval = getSendApproval(item, `second_${followUp.kind}`);
  return {
    kind: `second_${followUp.kind}`,
    due: followUp.due,
    approval,
    scheduled,
    changed:
      !approval &&
      Boolean(getSendApproval(item, `second_${followUp.kind === "a" ? "b" : "a"}`)),
  };
}

const REVIEW_SITE = "https://proposal-review-three.vercel.app";
export const reviewDesignUrl = (code: string, folder: string) =>
  `${REVIEW_SITE}/${encodeURIComponent(code)}/${encodeURIComponent(folder)}/index.html`;

export function readApprovals(items: OutreachItem[], now = new Date()) {
  const today = newYorkDate(now);
  return {
    today,
    sentToday: items
      .flatMap((item) => item.events)
      .filter((event) => event.kind === "sent" && newYorkDate(event.occurred_at) === today)
      .length,
    designs: items.flatMap((item) => {
      const design = getDesignState(item);
      return design
        ? [
            {
              id: item.id,
              code: item.code,
              firm: item.firm_name,
              about: [item.trade, item.city].filter(Boolean).join(", "),
              website: item.website,
              folders: item.review_designs!,
              ...design,
            },
          ]
        : [];
    }),
    sends: items
      .flatMap((item) => {
        const entry = getSendEntry(item, now);
        const holds = getRecordHolds(item, items);
        // The email in Gmail is not the one that would go out now. Never send both.
        if (entry?.scheduled && entry.scheduled !== entry.approval)
          holds.push(
            "Gmail에 다른 메일이 예약되어 있습니다. Gmail에서 예약을 취소한 뒤 여기에서 승인도 취소하세요.",
          );
        return entry
          ? [
              {
                id: item.id,
                code: item.code,
                slug: item.slug!,
                firm: item.firm_name,
                about: [item.trade, item.city].filter(Boolean).join(", "),
                to: item.email!,
                holds,
                ...entry,
              },
            ]
          : [];
      })
      .sort(
        (a, b) =>
          (a.due ?? "").localeCompare(b.due ?? "") || a.firm.localeCompare(b.firm),
      ),
  };
}
export type Approvals = ReturnType<typeof readApprovals>;
