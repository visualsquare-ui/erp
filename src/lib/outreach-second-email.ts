import {
  boldPart,
  companyName,
  getGreeting,
  getPageDesigns,
  imagePart,
  layoutEmail,
  linkPart,
  proposalPageUrl,
  withEmailSource,
  type Design,
  type FirstEmailInput,
  type ProposalAssets,
} from "@/lib/outreach-email";
import type { FollowUp } from "@/lib/outreach";

/**
 * The second and last email of the proposal: "a" to a firm that looked at the
 * designs, "b" to one that did not. Neither says that we know which one it is.
 */
export const SECOND_EMAIL_VERSION = "second-email-2026-12-27";

const SHORT = 60;

/** The opening of a design's own description on the proposal page, for one paragraph. */
export function getDesignLead(what: string): string {
  // "Mr. Kayser", "P.C." and "Adrian T. Solomon" do not end a sentence.
  const sentences = what
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=(?:[^\s.][^\s.]|\d)[.!?]["”]?)(?<!\b(?:Mr|Mrs|Ms|Dr|Esq|St|Jr|Sr|Inc|Co|No|vs)\.)\s+(?=["“A-Z])/);
  let lead = sentences[0];
  for (const sentence of sentences.slice(1)) {
    // Later sentences may be lists of facts, or a note on how a picture was made.
    if (lead.length >= SHORT || /[:;]|generated/.test(sentence)) break;
    lead += ` ${sentence}`;
  }
  return lead;
}

export function renderSecondEmail(
  kind: FollowUp["kind"],
  { firm_name, contact_name, slug }: FirstEmailInput,
  /** The design the first email did not show. Only "b" uses it. */
  other: { what: string },
  imageSrc: string,
  designs: Design[] = ["a", "b", "c"],
) {
  const two = designs.length === 2;
  const company = companyName(firm_name);
  const greeting = getGreeting(contact_name);
  const url = withEmailSource(proposalPageUrl(slug));
  // "Inc." already ends the sentence.
  const stop = company.endsWith(".") ? "" : ".";

  return {
    // "a" answers our own first email in the same conversation. Its subject is that
    // email's, which only Gmail knows, so it is never made up here.
    subject: kind === "a" ? null : `Another website design idea for ${company}`,
    greeting,
    url,
    ...layoutEmail(
      kind === "a"
        ? [
            greeting,
            `I wanted to see if ${two ? "either of the two" : "any of the three"} designs we created for ${company} caught your eye.`,
            "If you like certain elements from different designs, we can combine them and tailor the website to better reflect your business.",
            linkPart(url, `View the ${two ? "two" : "three"} designs again →`, false),
            boldPart(
              `Even a quick reply with **${two ? "A or B" : "A, B, or C"}** would be helpful. I’d love to know which direction you prefer.`,
            ),
          ]
        : [
            greeting,
            `I wanted to share another design we created for ${company}${stop}`,
            `This concept takes a different visual approach. ${getDesignLead(other.what)}`,
            imagePart(url, imageSrc, `Another website design preview for ${company}`),
            linkPart(url, `Explore ${two ? "both" : "all three"} website designs →`),
            boldPart(
              "If one of the designs feels right for your business, we can customize and launch it for a **one-time fee of $500, with no upfront payment or required monthly subscription.**",
            ),
            "I’d be happy to answer any questions.",
          ],
    ),
  };
}

/** The page starts with the design of the first email, so the second one is still new. */
export const getUnseenDesign = (assets: ProposalAssets | null) =>
  assets?.options.length === getPageDesigns(assets).length ? assets.options[1] : null;
