import type { OutreachProposalRow, OutreachStats } from "@/lib/outreach";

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
export const designImageUrl = (slug: string) => `${SITE}/${slug}/img/a-desk.webp`;
export const designPageUrl = (slug: string, design: "a" | "b" | "c") =>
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

export function renderFirstEmail(
  { firm_name, contact_name, slug }: FirstEmailInput,
  imageSrc: string,
) {
  const company = firm_name.replace(/\s+/g, " ").trim();
  const greeting = getGreeting(contact_name);
  const url = withEmailSource(proposalPageUrl(slug));
  const intro = `I’m Jaemin from Visual Square, a design studio in Fort Lee, NJ. We reviewed the website for ${company} and created three new website concepts specifically for your business.`;
  const lead = "Here’s one of the designs we prepared for you.";
  const link = "Explore all three website designs →";
  const offer =
    "If you like a design, we can customize and launch your website for a one-time fee of ";
  const price = "$500. No upfront payment and no required monthly subscription.";
  const question =
    "Which design feels right for your business? I’d love to hear your thoughts.";
  const notice =
    "This is a promotional email from Visual Square LLC. If you’d prefer not to receive further emails, simply reply “No thanks.”";
  const address = "2160 N Central Rd., Fort Lee, NJ 07024";

  const p = (html: string) => `<p style="margin:0 0 16px">${html}</p>`;
  const href = escapeHtml(url);

  return {
    subject: `Three new website designs for ${company}`,
    greeting,
    url,
    html: [
      `<div style="max-width:600px;background:#ffffff;color:#222222;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;text-align:left">`,
      p(escapeHtml(greeting)),
      p(escapeHtml(intro)),
      p(lead),
      p(
        `<a href="${href}" style="color:#0b57d0"><img src="${escapeHtml(imageSrc)}" alt="${escapeHtml(`Website design preview for ${company}`)}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></a>`,
      ),
      p(
        `<a href="${href}" style="color:#0b57d0;font-weight:bold;text-decoration:underline">${link}</a>`,
      ),
      p(`${offer}<b>${price}</b>`),
      p(question),
      p("Best regards,"),
      p(
        `<b>Jaemin Koo</b><br>Visual Square LLC<br>(201) 500-8842<br><a href="mailto:hello@visualsquare.com" style="color:#0b57d0">hello@visualsquare.com</a><br>${address}`,
      ),
      `<p style="margin:0;font-size:13px;line-height:1.5;color:#666666">${notice}</p>`,
      "</div>",
    ].join(""),
    text: [
      greeting,
      intro,
      lead,
      `${link}\n${url}`,
      offer + price,
      question,
      "Best regards,",
      `Jaemin Koo\nVisual Square LLC\n(201) 500-8842\nhello@visualsquare.com\n${address}`,
      notice,
    ].join("\n\n"),
  };
}

/** What the live proposal pages answered. */
export type ProposalAssets = {
  namesFirm: boolean;
  image: boolean;
  designs: Record<"a" | "b" | "c", boolean>;
};

export type FirstEmailCandidate = OutreachProposalRow &
  Pick<
    OutreachStats,
    "first_sent_at" | "last_reply_at" | "declined"
  >;

const sameEmail = (a: string | null, b: string | null) =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

/** Reasons to hold this one firm's email. Empty means it may be drafted. */
export function getFirstEmailHolds(
  item: FirstEmailCandidate,
  all: FirstEmailCandidate[],
  assets: ProposalAssets | null,
): string[] {
  const holds: string[] = [];
  const others = all.filter(
    (other) => other.id !== item.id && sameEmail(other.email, item.email),
  );

  if (!item.email?.trim()) holds.push("이메일 주소가 없습니다.");
  else if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(item.email.trim()))
    holds.push(`이메일 주소 형식이 잘못됐습니다: ${item.email}`);
  if (!item.firm_name.trim()) holds.push("회사명이 없습니다.");

  if (item.declined || others.some((other) => other.declined))
    holds.push("수신을 거절한 주소입니다.");
  if (item.outcome)
    holds.push("이미 결과(계약, 거절, 보류)가 정해진 업체입니다.");
  if (item.first_sent_at) holds.push("이미 1차 메일을 보냈습니다.");
  else if (item.last_reply_at) holds.push("이미 답장이 온 업체입니다.");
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
  if (!assets) {
    holds.push("제안서 페이지를 열어 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요.");
    return holds;
  }
  if (!assets.namesFirm)
    holds.push("제안서 페이지가 열리지 않거나, 페이지에 이 회사명이 없습니다.");
  if (!assets.image) holds.push("Design A 미리보기 이미지가 없습니다.");
  const missing = (["a", "b", "c"] as const).filter(
    (design) => !assets.designs[design],
  );
  if (missing.length > 0)
    holds.push(
      `준비되지 않은 디자인이 있습니다: ${missing.map((design) => design.toUpperCase()).join(", ")}`,
    );
  return holds;
}

/** Catches a template mistake before a customer can see it. */
export const hasPlaceholder = (...parts: string[]) =>
  parts.some((part) =>
    /\{\{|\}\}|\[(?:design|image|preview|company|name)\b|\bundefined\b/i.test(part),
  );
