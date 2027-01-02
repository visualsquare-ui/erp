import { addBusinessDays, newYorkDate, toMailingDay } from "@/lib/business-days";
import { isGift } from "@/lib/outreach-gifts";
import { getFirstLook, type OutreachReading } from "@/lib/outreach-visits";

export type OutreachOutcome = "won" | "lost" | "on_hold";
export type OutreachStage =
  | "making"
  | "ready"
  | "sent"
  | "viewed"
  | "replied"
  | "bounced"
  | OutreachOutcome;
export type OutreachEventKind =
  | "sent"
  | "reply"
  | "auto_reply"
  | "bounce"
  | "view";

export type OutreachEventRow = {
  id: string;
  kind: OutreachEventKind;
  occurred_at: string;
  page: string | null;
  snippet: string | null;
};

export type OutreachProposalRow = {
  id: string;
  created_at: string;
  code: string;
  slug: string | null;
  firm_name: string;
  contact_name: string | null;
  email: string | null;
  website: string | null;
  /** What their current site is made with. "unknown" opened but shows no mark, null was not checked. */
  site_builder: string | null;
  trade: string | null;
  city: string | null;
  batch: number | null;
  outcome: OutreachOutcome | null;
  outcome_at: string | null;
  page_down_at: string | null;
  memo: string | null;
  /** New York date the printed proposal was posted. */
  mailed_on: string | null;
  /** The owner's own 1 to 10. Not the interest that `reading` works out from visits. */
  potential_score: number | null;
  /** Folders of designs A, B and C on the review site, before the page exists. */
  review_designs?: string[] | null;
  review_uploaded_at?: string | null;
  converted_client_id: string | null;
  converted_job_id: string | null;
};

export type OutreachStats = {
  first_sent_at: string | null;
  last_sent_at: string | null;
  sent_count: number;
  last_reply_at: string | null;
  last_bounce_at: string | null;
  declined: boolean;
  last_view_at: string | null;
  view_count: number;
  viewed_designs: string[];
};

/** "second_a" and "second_b" are the two second emails, to who looked and who did not. */
export type ApprovalKind = "design" | "first" | "second_a" | "second_b";
export type OutreachApprovalRow = {
  id: string;
  kind: ApprovalKind;
  decision: "approved" | "changes";
  note: string | null;
  to_email: string | null;
  decided_by: string;
  decided_at: string;
  /** Set once the approved email is scheduled in Gmail. */
  scheduled_for: string | null;
};

/** A firm nobody may contact, whether by mail, phone or post. */
export type OutreachBlockRow = {
  id: string;
  proposal_id: string | null;
  firm_name: string;
  email: string | null;
  website: string | null;
  reason: string | null;
  created_by: string;
  created_at: string;
};

type Gates = {
  approvals?: OutreachApprovalRow[];
  block?: OutreachBlockRow | null;
};

export type OutreachItem = OutreachProposalRow &
  OutreachStats & {
    events: OutreachEventRow[];
    reading: OutreachReading;
    approvals: OutreachApprovalRow[];
    block: OutreachBlockRow | null;
  };

const norm = (value: string | null | undefined) =>
  (value ?? "").trim().toLowerCase().replace(/^(?:https?:\/\/)?(?:www\.)?/, "").replace(/\/+$/, "");
const same = (a: string | null | undefined, b: string | null | undefined) =>
  norm(a) !== "" && norm(a) === norm(b);

/** The block that covers this firm, also when it was registered again under another code. */
export const findBlock = (
  item: Pick<OutreachProposalRow, "id" | "email" | "website">,
  blocks: OutreachBlockRow[],
) =>
  blocks.find(
    (block) =>
      block.proposal_id === item.id ||
      same(block.email, item.email) ||
      same(block.website, item.website),
  ) ?? null;

/** An email approval counts only for the kind and the address that were approved. */
export const getSendApproval = (
  item: Pick<OutreachProposalRow, "email"> & Gates,
  kind: Exclude<ApprovalKind, "design">,
) =>
  item.approvals?.find(
    (row) =>
      row.kind === kind && row.decision === "approved" && same(row.to_email, item.email),
  ) ?? null;

/** An email still waiting in Gmail, whatever kind or address it was approved for. */
export const getScheduledSend = (
  item: Pick<OutreachStats, "last_sent_at"> & Gates,
) =>
  item.approvals?.find(
    (row) =>
      row.kind !== "design" &&
      row.scheduled_for &&
      // Gmail may send a little early.
      time(item.last_sent_at) < time(row.scheduled_for) - 5 * 60_000,
  ) ?? null;

export const EMPTY_OUTREACH_STATS: OutreachStats = {
  first_sent_at: null,
  last_sent_at: null,
  sent_count: 0,
  last_reply_at: null,
  last_bounce_at: null,
  declined: false,
  last_view_at: null,
  view_count: 0,
  viewed_designs: [],
};

/** Working days before the second email: after they looked, or after we wrote. */
export const FOLLOW_UP_DAYS = { a: 2, b: 4 } as const;
/** Days without an answer to the second email before closing. */
export const CLOSE_AFTER_DAYS = 14;

const DAY = 24 * 60 * 60 * 1000;
const time = (value: string | null) => (value ? new Date(value).getTime() : 0);

type StageInput = Pick<OutreachProposalRow, "outcome" | "slug"> &
  OutreachStats;

export function getOutreachStage(item: StageInput): OutreachStage {
  if (item.outcome) return item.outcome;
  if (item.last_reply_at) return "replied";
  if (item.last_bounce_at && time(item.last_bounce_at) >= time(item.last_sent_at))
    return "bounced";
  if (item.last_view_at) return "viewed";
  if (item.first_sent_at) return "sent";
  // A firm is registered with a slug only once its proposal page is built.
  return item.slug ? "ready" : "making";
}

/** When a firm last moved: we wrote, they opened a design, or they answered. */
export const getLastActivity = (
  item: Pick<OutreachStats, "last_sent_at" | "last_view_at" | "last_reply_at">,
) =>
  Math.max(
    time(item.last_sent_at),
    time(item.last_view_at),
    time(item.last_reply_at),
  );

/** The mailing date from the form. Undefined means the input cannot be saved. */
export function parseMailedOn(
  checked: boolean,
  value: string | null,
): string | null | undefined {
  if (!checked) return null;
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  // "2027-02-31" would otherwise roll over to March.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
    ? value
    : undefined;
}

/** The score picked in the list. Null clears it, undefined means it cannot be saved. */
export function parsePotentialScore(value: unknown): number | null | undefined {
  if (value === "") return null;
  return typeof value === "string" && /^(?:[1-9]|10)$/.test(value)
    ? Number(value)
    : undefined;
}

export type PotentialOrder = "high" | "low";

/** Sorts by the owner's score. Firms without one stay last either way, in the order they had. */
export const byPotential =
  (order: PotentialOrder) =>
  (
    a: Pick<OutreachProposalRow, "potential_score">,
    b: Pick<OutreachProposalRow, "potential_score">,
  ) => {
    if (a.potential_score === null || b.potential_score === null)
      return Number(a.potential_score === null) - Number(b.potential_score === null);
    return order === "high"
      ? b.potential_score - a.potential_score
      : a.potential_score - b.potential_score;
  };

export type OutreachTask = { label: string; urgent: boolean };

/** Refused, and has not written again since. These sit apart, below everything else. */
export const isRejected = (
  item: StageInput & Pick<OutreachProposalRow, "outcome_at">,
) => item.outcome === "lost" && !wroteAfterClosing(item);

// Our own mail after their answer means we have dealt with it.
const wroteAfterClosing = (
  item: StageInput & Pick<OutreachProposalRow, "outcome_at">,
) =>
  Boolean(item.outcome) &&
  time(item.last_reply_at) >
    Math.max(time(item.outcome_at), time(item.last_sent_at));

/** What someone has to do now. Null means the next move is not ours yet. */
export function getOutreachTask(
  item: StageInput &
    Pick<
      OutreachProposalRow,
      | "code"
      | "email"
      | "mailed_on"
      | "outcome_at"
      | "page_down_at"
      | "converted_client_id"
    > &
    Pick<OutreachItem, "reading"> &
    Gates,
  now = new Date(),
): OutreachTask | null {
  const stage = getOutreachStage(item);

  // A closed firm that writes again must not stay hidden.
  if (wroteAfterClosing(item))
    return { label: "답장하기", urgent: true };
  if (item.block && !item.outcome) return null;
  // A gift asks nothing of us but an answer when they write.
  if (isGift(item) && !item.outcome && stage !== "replied") return null;
  if (stage === "on_hold" || stage === "making") return null;
  if (stage === "won")
    return item.converted_client_id
      ? null
      : { label: "고객으로 등록", urgent: true };
  if (stage === "lost")
    return item.slug && !item.page_down_at
      ? { label: "제안서 내리기", urgent: true }
      : null;
  if (stage === "bounced") return { label: "이메일 주소 다시 찾기", urgent: true };
  const scheduled = getScheduledSend(item);
  if (stage === "ready") {
    if (scheduled) return { label: "Gmail 예약됨", urgent: false };
    if (item.email)
      return {
        label: getSendApproval(item, "first") ? "Gmail에서 보내기" : "1차 발송 승인",
        urgent: false,
      };
    // Reached by post instead.
    return item.mailed_on ? null : { label: "이메일 주소 찾기", urgent: false };
  }
  if (stage === "replied") {
    if (time(item.last_sent_at) > time(item.last_reply_at)) return null;
    return item.declined
      ? { label: "거절로 보임, 확인", urgent: true }
      : { label: "답장하기", urgent: true };
  }

  const quietDays = (now.getTime() - time(item.last_sent_at)) / DAY;
  if (item.sent_count < 2) {
    if (item.reading.clicks.includes("decline"))
      return { label: "거절 단추를 누름, 확인", urgent: true };
    if (scheduled) return { label: "Gmail 예약됨", urgent: false };
    const followUp = getFollowUp(item);
    return followUp && followUp.due <= newYorkDate(now)
      ? {
          label: `${
            getSendApproval(item, `second_${followUp.kind}`)
              ? "2차 메일 보내기"
              : "2차 발송 승인"
          } (${FOLLOW_UP_LABELS[followUp.kind]})`,
          urgent: followUp.kind === "a",
        }
      : null;
  }
  return quietDays >= CLOSE_AFTER_DAYS
    ? { label: "거절이나 보류로 정리", urgent: false }
    : null;
}

/** a: they looked at the designs, so ask which one. b: they did not, so show another. */
export type FollowUp = { kind: "a" | "b"; /** New York date */ due: string };
export const FOLLOW_UP_LABELS = { a: "본 고객", b: "안 본 고객" } as const;

/**
 * The one second email. The kind follows what is known now, so a firm that looks
 * at the last moment moves from b to a. Null once they answer, refuse or bounce.
 */
export function getFollowUp(
  item: StageInput & Pick<OutreachItem, "code" | "reading"> & Gates,
): FollowUp | null {
  const stage = getOutreachStage(item);
  if (
    item.block ||
    isGift(item) ||
    (stage !== "sent" && stage !== "viewed") ||
    item.sent_count >= 2 ||
    !item.last_sent_at ||
    item.reading.clicks.includes("decline")
  )
    return null;
  const look = getFirstLook(item.reading);
  const kind = look ? "a" : "b";
  return {
    kind,
    due: toMailingDay(
      addBusinessDays(newYorkDate(look ?? item.last_sent_at), FOLLOW_UP_DAYS[kind]),
    ),
  };
}

/** Only the words the sender wrote, without our quoted email below them. */
export function stripQuotedText(text: string): string {
  return text
    .replace(/\r/g, "")
    .split(
      /\n?\s*On [^\n]{5,120}(?:\n[^\n]{0,120})?\bwrote:|\n-{2,}\s*Original Message|\n_{8,}|\nFrom: [^\n]+\n(?:Sent|Date|To):/i,
    )[0]
    .split("\n")
    .filter((line) => !line.startsWith(">"))
    .join("\n")
    .replace(/\s+/g, " ")
    .trim();
}

export function looksDeclined(text: string): boolean {
  return /\bno,?\s+thank(?:s|\s+you)\b|\bnot interested\b|\btake (?:the|this|it|our) (?:page |site )?down\b|\bunsubscribe\b|\bremove (?:me|us)\b|\bstop (?:emailing|contacting)\b|\b(?:do not|don['’]t) (?:contact|email)\b/i.test(
    text,
  );
}

/**
 * A refusal short and plain enough to file without a person reading it first.
 * Anything longer, mixed or asking something stays "거절로 보임, 확인", so a lead
 * is never closed by a stray "unsubscribe" in a signature.
 */
export function isClearRefusal(text: string): boolean {
  return (
    looksDeclined(text) &&
    text.length <= 160 &&
    !/\?|\b(?:but|however|although|unless|instead|maybe|later)\b/i.test(text)
  );
}

/** Asked not to be contacted at all, which is more than declining this proposal. */
export const asksToStop = (text: string) =>
  isClearRefusal(text) &&
  /\bunsubscribe\b|\bremove (?:me|us)\b|\bstop (?:emailing|contacting)\b|\b(?:do not|don['’]t) (?:contact|email)\b/i.test(
    text,
  );

export type IncomingMessage = {
  slug: string;
  messageId: string;
  at: string;
  direction: "out" | "in";
  from: string;
  subject: string;
  text: string;
  auto: boolean;
  spam: boolean;
};

export function parseIncomingMessage(value: unknown): IncomingMessage | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const str = (key: string, max: number) =>
    typeof v[key] === "string" ? (v[key] as string).slice(0, max) : "";
  const slug = str("slug", 80);
  const messageId = str("messageId", 80);
  const date = new Date(str("at", 40));

  if (
    !/^[a-z0-9-]+$/.test(slug) ||
    !/^[a-zA-Z0-9_-]+$/.test(messageId) ||
    Number.isNaN(date.getTime()) ||
    (v.direction !== "in" && v.direction !== "out")
  )
    return null;

  return {
    slug,
    messageId,
    at: date.toISOString(),
    direction: v.direction,
    from: str("from", 200),
    subject: str("subject", 300),
    text: str("text", 4000),
    auto: v.auto === true,
    spam: v.spam === true,
  };
}

/** Null means the message says nothing about the stage, such as a delay notice. */
export function toOutreachEvent(message: IncomingMessage) {
  const base = {
    occurred_at: message.at,
    source_id: `gmail:${message.messageId}`,
  };
  if (message.direction === "out")
    return { ...base, kind: "sent" as const, snippet: null, declined: false };

  const sender = (message.from.match(/<([^>]+)>/)?.[1] ?? message.from).trim();
  // Our own mail waiting in Gmail's Scheduled folder has no SENT label yet.
  if (sender.toLowerCase() === "hello@visualsquare.com") return null;
  if (/^(mailer-daemon|postmaster)@/i.test(sender))
    return /delay|incomplete/i.test(message.subject)
      ? null
      : { ...base, kind: "bounce" as const, snippet: null, declined: false };

  const words = stripQuotedText(message.text);
  // Some offices' servers send a receipt notice without any automatic header.
  const auto =
    message.auto || /^(?:re:\s*)?your e?-?mail to \S+@/i.test(message.subject);
  // Staff have to know to look in the spam folder to answer.
  const snippet = `${message.spam ? "[스팸함] " : ""}${words}`.trim();
  return {
    ...base,
    kind: auto ? ("auto_reply" as const) : ("reply" as const),
    snippet: snippet.slice(0, 300) || null,
    declined:
      !auto &&
      (looksDeclined(words) || /^no thanks:/i.test(message.subject)),
  };
}

export type ProposalRegistration = Pick<
  OutreachProposalRow,
  | "code"
  | "slug"
  | "firm_name"
  | "contact_name"
  | "email"
  | "website"
  | "trade"
  | "city"
  | "batch"
> &
  Pick<OutreachProposalRow, "review_designs" | "review_uploaded_at"> &
  Partial<Pick<OutreachProposalRow, "site_builder">>;

export function parseRegistration(value: unknown): ProposalRegistration | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const str = (key: string) =>
    typeof v[key] === "string" && (v[key] as string).trim()
      ? (v[key] as string).trim().slice(0, 300)
      : null;
  const code = str("code");
  const firmName = str("firm_name");
  const slug = str("slug");

  if (!code || !firmName || (slug && !/^[a-z0-9-]+$/.test(slug))) return null;

  const designs = Array.isArray(v.review_designs) ? v.review_designs : [];
  const uploaded = new Date(str("review_uploaded_at") ?? "");
  const review =
    // New firms get two designs, earlier ones have three.
    (designs.length === 2 || designs.length === 3) &&
    designs.every((name) => typeof name === "string" && /^[a-z0-9-]{1,40}$/.test(name)) &&
    !Number.isNaN(uploaded.getTime())
      ? { review_designs: designs as string[], review_uploaded_at: uploaded.toISOString() }
      : { review_designs: null, review_uploaded_at: null };

  return {
    ...review,
    // Left out when the tool did not send it, so what is saved stays.
    ...("site_builder" in v
      ? { site_builder: str("site_builder")?.slice(0, 40) ?? null }
      : {}),
    code,
    slug,
    firm_name: firmName,
    contact_name: str("contact_name"),
    email: str("email"),
    website: str("website"),
    trade: str("trade"),
    city: str("city"),
    batch: typeof v.batch === "number" ? v.batch : null,
  };
}
