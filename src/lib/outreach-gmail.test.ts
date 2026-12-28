import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseIncomingMessage, toOutreachEvent } from "./outreach";

const script = readFileSync("scripts/outreach-gmail/Code.gs", "utf8");
const changedThreads = new Function(`${script}; return changedThreads;`)() as (
  threads: { id: string; historyId: string }[],
  mark: number,
) => { id: string }[];
const readThread = new Function(`${script}; return readThread;`)() as (
  messages: unknown[],
  proposals: unknown[],
  decode: (data: string) => string,
) => { slug: string; direction: string; text: string }[];

const proposals = [
  { slug: "pico-1", email: "DPico@PicoLawLLC.com", firm_name: "Pico Law", website: "picolawllc.com" },
  { slug: "roth-1", email: "andy@gmail.com", firm_name: "Roth, LLC", website: "rothlaw.com" },
];
const decode = (data: string) => Buffer.from(data, "base64url").toString();
const mail = (
  id: string,
  labelIds: string[],
  from: string,
  subject: string,
  html: string,
  extra: { name: string; value: string }[] = [],
) => ({
  id,
  labelIds,
  internalDate: "1797990665000",
  payload: {
    mimeType: "multipart/alternative",
    headers: [{ name: "From", value: from }, { name: "Subject", value: subject }, ...extra],
    parts: [{ mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } }],
  },
});
const ours = mail("m1", ["SENT"], "Jaemin Koo <hello@visualsquare.com>", "[Visual Square] Three", '<a href="https://visualsquare.com/proposals/pico-1">See</a>');
const run = (...messages: unknown[]) => readThread(messages, proposals, decode);

describe("Gmail script", () => {
  it("matches a sent proposal and its answers, whoever answers", () => {
    const reply = mail("m2", ["INBOX"], "Assistant <x@other.com>", "Re: Three", 'Tell me more<br><div class="gmail_quote">reply "no thanks"</div>');
    const result = run(ours, reply);
    expect(result.map((m) => [m.slug, m.direction, m.text])).toEqual([
      ["pico-1", "out", ""],
      ["pico-1", "in", "Tell me more"],
    ]);
    expect(toOutreachEvent(parseIncomingMessage(result[1])!)).toMatchObject({ kind: "reply", declined: false });
  });

  it("matches new emails by button subject, address or office domain", () => {
    expect(run(mail("m3", ["INBOX"], "a@b.com", "No thanks: Roth, LLC", "x"))[0].slug).toBe("roth-1");
    expect(run(mail("m4", ["INBOX"], "Andy <andy@gmail.com>", "Hi", "x"))[0].slug).toBe("roth-1");
    expect(run(mail("m5", ["INBOX"], "staff@picolawllc.com", "Hi", "x"))[0].slug).toBe("pico-1");
    expect(run(mail("m9", ["INBOX"], "office@rothlaw.com", "Hi", "x"))[0].slug).toBe("roth-1");
  });

  it("leaves unrelated mail, drafts and strangers on Gmail alone", () => {
    expect(run(mail("m6", ["INBOX"], "someone@gmail.com", "Hi", "x"))).toEqual([]);
    expect(run(mail("m7", ["SENT"], "hello@visualsquare.com", "Invoice", "visualsquare.com"))).toEqual([]);
    expect(run({ ...ours, labelIds: ["DRAFT"] })).toEqual([]);
  });

  it("does not take our own scheduled mail for an answer", () => {
    const waiting = mail("m14", [], "Jaemin Koo <hello@visualsquare.com>", "Re: Three", 'Or simply reply "No thanks."');
    expect(run(ours, waiting).map((m) => m.direction)).toEqual(["out"]);
    expect(run(ours, { ...waiting, labelIds: ["SENT"] }).map((m) => m.direction)).toEqual(["out", "out"]);
  });

  it("marks automatic answers", () => {
    const away = mail("m8", ["INBOX"], "d@picolawllc.com", "Away", "Back Monday", [{ name: "Auto-Submitted", value: "auto-replied" }]);
    expect(toOutreachEvent(parseIncomingMessage(run(ours, away)[1])!)?.kind).toBe("auto_reply");
  });

  it("reads answers that Gmail put in spam and says where they are", () => {
    const junk = mail("m10", ["SPAM"], "Pico <dpico@picolawllc.com>", "Re: Three", "No thanks");
    const event = toOutreachEvent(parseIncomingMessage(run(ours, junk)[1])!);
    expect(event).toMatchObject({ kind: "reply", snippet: "[스팸함] No thanks", declined: true });
    expect(run(mail("m11", ["SPAM"], "dental leads <x@leads.com>", "Hi", "x"))).toEqual([]);
    expect(run(mail("m12", ["TRASH"], "dpico@picolawllc.com", "Hi", "x"))).toEqual([]);
  });

  it("marks a receipt notice without automatic headers as automatic", () => {
    const notice = mail("m13", ["SPAM"], "d@picolawllc.com", "Re: Your mail to d@picolawllc.com", "Received");
    expect(toOutreachEvent(parseIncomingMessage(run(notice)[0])!)?.kind).toBe("auto_reply");
  });

  it("reads only mail that changed since the last run, oldest change first", () => {
    const threads = [{ id: "c", historyId: "1002" }, { id: "a", historyId: "998" }, { id: "b", historyId: "1001" }];
    expect(changedThreads(threads, 998).map((t) => t.id)).toEqual(["b", "c"]);
    expect(changedThreads(threads, 0).map((t) => t.id)).toEqual(["a", "b", "c"]);
  });
});
