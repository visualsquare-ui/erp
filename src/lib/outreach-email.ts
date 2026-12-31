import { isGift } from "@/lib/outreach-gifts";
import type {
  OutreachBlockRow,
  OutreachProposalRow,
  OutreachStats,
} from "@/lib/outreach";
import { getRegion } from "@/lib/outreach-regions";

/**
 * The first email of the $500 website proposal, as approved on 2026-12-26.
 * The ERP preview and the Gmail draft both come from renderFirstEmail, so they
 * cannot differ. Mail already drafted or scheduled in Gmail is never read or changed.
 */
export const FIRST_EMAIL_VERSION = "first-email-2026-12-26";

const SITE = "https://visualsquare.com/proposals";
/** The Gmail draft tool names inline files by position: the first one is att0. */
export const GMAIL_IMAGE_SRC = "cid:att0";

export const proposalPageUrl = (slug: string) => `${SITE}/${slug}`;
export type Design = "a" | "b" | "c";
export const designImageUrl = (slug: string, design: Design = "a") =>
  `${SITE}/${slug}/img/${design}-desk.webp`;
export const designPageUrl = (slug: string, design: Design) =>
  `${SITE}/${slug}/${design}/index.html`;

/** Marks a visit as coming from the email, keeping any other query and anchor. */
export function withEmailSource(address: string): string {
  const url = new URL(address);
  url.searchParams.set("source", "email");
  return url.toString();
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const CREDENTIALS =
  /,?\s+(?:Esq|CPA|EA|DDS|DMD|D\.D\.S|D\.M\.D|MD|M\.D|DVM|DC|PhD|AIA|Jr|Sr|II|III|IV)\.?(?=$|,|\s)/gi;
const BUSINESS =
  /[&\d@]|\b(?:team|staff|office|offices|firm|law|legal|counsel|company|co|corp|inc|llc|llp|pllc|pc|group|associates|partners|services?|accounting|accountants?|bookkeeping|tax|financial|advisors?|consulting|architects?|architecture|design|studio|furniture|custom|kitchens?|cabinets?|dental|medical|clinic|center|hospital|health|owner|manager|sir|madam)\b/i;

/**
 * "Hi Sandra," when the first name is known, otherwise "Hello,". A surname alone
 * ("Mr. Kobyluch") or an office name is never turned into a guess. Doctors keep
 * their title, as in the mail approved so far.
 */
export function getGreeting(contactName: string | null): string {
  const people = (contactName ?? "")
    .replace(CREDENTIALS, "")
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
    .map((person) => person.trim())
    .filter(Boolean);
  const names = people.map((person) => {
    if (BUSINESS.test(person)) return null;
    if (/^Dr\.?\s+\S/i.test(person)) return person;
    if (/^(?:Mr|Mrs|Ms|Miss|Mx)\.?\s/i.test(person)) return null;
    const words = person.split(/\s+/);
    // "R. Joseph Coryat" goes by Joseph. "J. Scaturro" leaves only a surname.
    const given = words.length > 1 ? words.slice(0, -1) : words;
    return given.find((word) => /^\p{Lu}[\p{L}'’-]+$/u.test(word)) ?? null;
  });

  if (names.length === 0 || names.includes(null)) return "Hello,";
  const last = names.pop();
  return `Hi ${names.length ? `${names.join(", ")} and ${last}` : last},`;
}

export type FirstEmailInput = Pick<
  OutreachProposalRow,
  "firm_name" | "contact_name"
> & { slug: string };

export const NOTICE =
  "This is a promotional email from Visual Square LLC. If you’d prefer not to receive further emails, simply reply “No thanks.”";
const ADDRESS = "2160 N Central Rd., Fort Lee, NJ 07024";

export const companyName = (firmName: string) => firmName.replace(/\s+/g, " ").trim();

const link = (url: string, label: string, bold = true) =>
  `<a href="${escapeHtml(url)}" style="color:#0b57d0;${bold ? "font-weight:bold;" : ""}text-decoration:underline">${label}</a>`;

/** A paragraph is plain text, or its HTML and text when they differ. */
export type EmailPart = string | { html: string; text: string | null };

export const linkPart = (url: string, label: string, bold = true): EmailPart => ({
  html: link(url, label, bold),
  text: `${label}\n${url}`,
});
export const imagePart = (url: string, src: string, alt: string): EmailPart => ({
  html: `<a href="${escapeHtml(url)}" style="color:#0b57d0"><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></a>`,
  text: null,
});
/** `**words**` become bold in the HTML version. */
export const boldPart = (text: string): EmailPart => ({
  html: escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>"),
  text: text.replaceAll("**", ""),
});

/** Every proposal email has the same frame, signature and notice. */
export function layoutEmail(parts: EmailPart[]): { html: string; text: string } {
  const p = (html: string) => `<p style="margin:0 0 16px">${html}</p>`;
  return {
    html: [
      `<div style="max-width:600px;background:#ffffff;color:#222222;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;text-align:left">`,
      ...parts.map((part) => p(typeof part === "string" ? escapeHtml(part) : part.html)),
      p("Best regards,"),
      p(
        `<b>Jaemin Koo</b><br>Visual Square LLC<br>(201) 500-8842<br><a href="mailto:hello@visualsquare.com" style="color:#0b57d0">hello@visualsquare.com</a><br>${ADDRESS}`,
      ),
      `<p style="margin:0;font-size:13px;line-height:1.5;color:#666666">${NOTICE}</p>`,
      "</div>",
    ].join(""),
    text: [
      ...parts.flatMap((part) => (typeof part === "string" ? part : (part.text ?? []))),
      "Best regards,",
      `Jaemin Koo\nVisual Square LLC\n(201) 500-8842\nhello@visualsquare.com\n${ADDRESS}`,
      NOTICE,
    ].join("\n\n"),
  };
}

export function renderFirstEmail(
  { firm_name, contact_name, slug }: FirstEmailInput,
  imageSrc: string,
  designs: Design[] = ["a", "b", "c"],
) {
  const two = designs.length === 2;
  const company = companyName(firm_name);
  const greeting = getGreeting(contact_name);
  const url = withEmailSource(proposalPageUrl(slug));

  return {
    subject: `${two ? "Two" : "Three"} new website designs for ${company}`,
    greeting,
    url,
    ...layoutEmail([
      greeting,
      `I’m Jaemin from Visual Square, a design studio in Fort Lee, NJ. We reviewed the website for ${company} and created ${two ? "two" : "three"} new website concepts specifically for your business.`,
      "Here’s one of the designs we prepared for you.",
      imagePart(url, imageSrc, `Website design preview for ${company}`),
      linkPart(url, `Explore ${two ? "both" : "all three"} website designs →`),
      boldPart(
        "If you like a design, we can customize and launch your website for a one-time fee of **$500. No upfront payment and no required monthly subscription.**",
      ),
      "Which design feels right for your business? I’d love to hear your thoughts.",
    ]),
  };
}

/** What the live proposal pages answered. */
export type ProposalAssets = {
  namesFirm: boolean;
  images: Record<Design, boolean>;
  designs: Record<Design, boolean>;
  /** In the order of the page, which starts with the design of the first email. */
  options: { design: Design; what: string }[];
};

/** Restaurants get two designs: the page shows exactly A and B, and no C was uploaded. */
export const getPageDesigns = (assets: ProposalAssets | null): Design[] =>
  assets &&
  !assets.designs.c &&
  !assets.images.c &&
  assets.options.map(({ design }) => design).sort().join("") === "ab"
    ? ["a", "b"]
    : ["a", "b", "c"];

export type FirstEmailCandidate = OutreachProposalRow &
  Pick<
    OutreachStats,
    "first_sent_at" | "last_reply_at" | "declined"
  > & { block?: OutreachBlockRow | null };

const sameEmail = (a: string | null, b: string | null) =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

/** The holds that our own records show, without opening the proposal page. */
export function getRecordHolds(
  item: FirstEmailCandidate,
  all: FirstEmailCandidate[],
  history: string[] = [],
): string[] {
  const holds: string[] = [];
  const others = all.filter(
    (other) => other.id !== item.id && sameEmail(other.email, item.email),
  );

  if (!item.email?.trim()) holds.push("이메일 주소가 없습니다.");
  else if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(item.email.trim()))
    holds.push(`이메일 주소 형식이 잘못됐습니다: ${item.email}`);
  if (!item.firm_name.trim()) holds.push("회사명이 없습니다.");

  if (!getRegion(item.city)?.open)
    holds.push(`아직 열지 않은 지역입니다: ${item.city ?? "도시 없음"}`);
  if (isGift(item)) holds.push("감사 선물로 드린 사이트입니다. 영업 메일을 보내지 않습니다.");
  if (item.block) holds.push("연락 차단 목록에 있는 업체입니다.");
  if (item.declined || others.some((other) => other.declined))
    holds.push("수신을 거절한 주소입니다.");
  if (item.outcome)
    holds.push("이미 결과(계약, 거절, 보류)가 정해진 업체입니다.");
  holds.push(...history);
  if (others.length > 0)
    holds.push(
      `다른 업체와 이메일 주소가 같습니다: ${others.map((other) => other.firm_name).join(", ")}`,
    );

  if (!item.slug) {
    holds.push("제안서 페이지를 아직 올리지 않았습니다.");
    return holds;
  }
  // Slugs are made as <code>-<random>, so another firm's page shows up here.
  if (!item.slug.startsWith(`${item.code}-`))
    holds.push(`제안서 주소(${item.slug})가 이 업체(${item.code})의 것이 아닙니다.`);
  if (item.page_down_at) holds.push("제안서 페이지를 내린 업체입니다.");
  return holds;
}

/**
 * Reasons to hold this one firm's email, whichever email it is. `history` holds the
 * reasons that come from the mail sent and received so far.
 */
export function getEmailHolds(
  item: FirstEmailCandidate,
  all: FirstEmailCandidate[],
  assets: ProposalAssets | null,
  history: string[],
  image: Design,
): string[] {
  const holds = getRecordHolds(item, all, history);
  if (!item.slug) return holds;
  if (!assets) {
    holds.push("제안서 페이지를 열어 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요.");
    return holds;
  }
  if (!assets.namesFirm)
    holds.push("제안서 페이지가 열리지 않거나, 페이지에 이 회사명이 없습니다.");
  if (!assets.images[image])
    holds.push(`Design ${image.toUpperCase()} 미리보기 이미지가 없습니다.`);
  const missing = getPageDesigns(assets).filter(
    (design) => !assets.designs[design],
  );
  if (missing.length > 0)
    holds.push(
      `준비되지 않은 디자인이 있습니다: ${missing.map((design) => design.toUpperCase()).join(", ")}`,
    );
  return holds;
}

/** Reasons to hold the first email. Empty means it may be drafted. */
export const getFirstEmailHolds = (
  item: FirstEmailCandidate,
  all: FirstEmailCandidate[],
  assets: ProposalAssets | null,
) =>
  getEmailHolds(
    item,
    all,
    assets,
    item.first_sent_at
      ? ["이미 1차 메일을 보냈습니다."]
      : item.last_reply_at
        ? ["이미 답장이 온 업체입니다."]
        : [],
    "a",
  );

/** Catches a template mistake before a customer can see it. */
export const hasPlaceholder = (...parts: string[]) =>
  parts.some((part) =>
    /\{\{|\}\}|\[(?:design|image|preview|company|name)\b|\bundefined\b/i.test(part),
  );
