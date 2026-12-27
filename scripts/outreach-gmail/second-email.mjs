// Prepares Gmail drafts of the second proposal email. It never talks to Gmail:
//   node scripts/outreach-gmail/second-email.mjs              everyone due today
//   node scripts/outreach-gmail/second-email.mjs <slug> ...   these firms, if due
// Run it in the morning of the day the mail goes out, not earlier: a firm that looks
// at the designs overnight gets the other email. The result is a JSON list whose
// `args` go to the hello@ draft tool as they are, once a person has approved them.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = os.homedir();
const mailDir =
  process.env.OUTREACH_MAIL_DIR ??
  path.join(home, "Downloads/vs-proposals/_kit/mail");
const erp = process.env.OUTREACH_ERP_URL ?? "https://erp.visualsquare.com";
const secret =
  process.env.OUTREACH_SYNC_SECRET ??
  fs.readFileSync(path.join(home, ".config/visualsquare/outreach-secret"), "utf8").trim();

async function ask(query = "") {
  const response = await fetch(`${erp}/api/outreach/second-email${query}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `ERP 응답 ${response.status}`);
  return body;
}

// Two things only these lists know: the subject of the mail that was really sent,
// and the second emails already prepared, which the ERP sees only once they are sent.
const subjects = new Map();
const drafted = new Map();
for (const file of fs.readdirSync(mailDir).filter((name) => name.endsWith(".json"))) {
  let list;
  try {
    list = JSON.parse(fs.readFileSync(path.join(mailDir, file), "utf8"));
  } catch {
    continue; // Some old working files here are not plain JSON.
  }
  if (!Array.isArray(list)) continue;
  for (const row of list) {
    if (!row?.slug) continue;
    if (file.startsWith("second-")) drafted.set(row.slug, file);
    else if (row.args?.subject) subjects.set(row.slug, row.args.subject);
  }
}

const imageDir = path.join(mailDir, "second");
fs.mkdirSync(imageDir, { recursive: true });
const asked = [...new Set(process.argv.slice(2))];
const slugs = asked.length > 0 ? asked : (await ask()).due.map((row) => row.slug);
const ready = [];
let held = 0;
const hold = (name, reasons) => {
  held += 1;
  console.log(`보류  ${name}: ${reasons.join(" / ")}`);
};

for (const slug of slugs) {
  if (drafted.has(slug)) {
    hold(slug, [`이미 만든 2차 메일이 있습니다(${drafted.get(slug)})`]);
    continue;
  }
  let body;
  try {
    body = await ask(`?slug=${encodeURIComponent(slug)}`);
  } catch (error) {
    hold(slug, [error.message]);
    continue;
  }
  const { email } = body;
  if (!email) {
    hold(body.firm_name, body.holds);
    continue;
  }

  const args = { to: [email.to], body: email.text, htmlBody: email.html };
  if (body.kind === "a") {
    // "Re:" is honest only on a real reply, under the subject the firm received.
    const subject = subjects.get(slug);
    if (!subject) {
      hold(body.firm_name, [
        `1차 메일의 실제 제목을 모릅니다. Gmail 메시지 ${email.replyTo}의 제목을 sent-subjects.json에 적어 주세요`,
      ]);
      continue;
    }
    args.subject = `Re: ${subject}`;
    args.replyToMessageId = email.replyTo;
  } else {
    args.subject = email.subject;
    // Outlook cannot show WebP, so the picture travels inside the mail as a JPEG.
    const picture = await fetch(email.image);
    if (!picture.ok) {
      hold(body.firm_name, [`Design ${email.design.toUpperCase()} 이미지를 받지 못했습니다`]);
      continue;
    }
    const jpg = path.join(imageDir, `${slug}.jpg`);
    execFileSync(
      "magick",
      ["webp:-", "-resize", "1196x", "-bordercolor", "#c9c9ce", "-border", "2", "-strip", "-quality", "84", jpg],
      { input: Buffer.from(await picture.arrayBuffer()) },
    );
    const sha = createHash("sha256").update(fs.readFileSync(jpg)).digest("hex");
    args.attachments = [
      {
        content: `sha256:${sha}:${jpg}`,
        filename: `design-${email.design}.jpg`,
        mimeType: "image/jpeg",
        inline: true,
      },
    ];
  }
  ready.push({
    firm: body.code,
    name: body.firm_name,
    slug,
    version: body.version,
    kind: body.kind,
    due: body.due,
    hello: email.greeting,
    args,
  });
  console.log(`준비  ${body.kind.toUpperCase()} ${body.firm_name} | ${email.greeting} | ${args.subject}`);
}

if (ready.length > 0) {
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const file = path.join(mailDir, `second-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(ready, null, 1));
  console.log(`\n${ready.length}통 준비: ${file}`);
}
console.log(`보류 ${held}곳`);
