// Prepares Gmail drafts of the first proposal email. It never talks to Gmail:
//   node scripts/outreach-gmail/first-email.mjs <slug> [<slug> ...]
// The text comes from the ERP, so it is the one shown in its preview. The result is
// a JSON list whose `args` go to the hello@ draft tool as they are. A person or a
// scheduler sends the drafts later, exactly as before.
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
const slugs = [...new Set(process.argv.slice(2))];
if (slugs.length === 0) {
  console.error("사용: node scripts/outreach-gmail/first-email.mjs <slug> [<slug> ...]");
  process.exit(1);
}

// The ERP learns of a mail only once it is sent. Drafted and scheduled mail is
// known from the lists this folder keeps, so nobody gets a second draft.
const drafted = new Map();
for (const file of fs.readdirSync(mailDir).filter((name) => name.endsWith(".json"))) {
  // Found by name, since some working files here are several lists in a row.
  const text = fs.readFileSync(path.join(mailDir, file), "utf8");
  for (const [, slug] of text.matchAll(/"slug"\s*:\s*"([^"]+)"/g)) drafted.set(slug, file);
}

const imageDir = path.join(mailDir, "first");
fs.mkdirSync(imageDir, { recursive: true });
const ready = [];
let held = 0;
const hold = (name, reasons) => {
  held += 1;
  console.log(`보류  ${name}: ${reasons.join(" / ")}`);
};

for (const slug of slugs) {
  if (drafted.has(slug)) {
    hold(slug, [`이미 만든 메일이 있습니다(${drafted.get(slug)})`]);
    continue;
  }
  const response = await fetch(
    `${erp}/api/outreach/first-email?slug=${encodeURIComponent(slug)}`,
    { headers: { Authorization: `Bearer ${secret}` } },
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    hold(slug, [body.error ?? `ERP 응답 ${response.status}`]);
    continue;
  }
  if (!body.email) {
    hold(body.firm_name, body.holds);
    continue;
  }

  // Outlook cannot show WebP, so the picture travels inside the mail as a JPEG.
  const picture = await fetch(body.email.image);
  if (!picture.ok) {
    hold(body.firm_name, ["Design A 이미지를 받지 못했습니다"]);
    continue;
  }
  const jpg = path.join(imageDir, `${slug}.jpg`);
  execFileSync(
    "magick",
    ["webp:-", "-resize", "1196x", "-bordercolor", "#c9c9ce", "-border", "2", "-strip", "-quality", "84", jpg],
    { input: Buffer.from(await picture.arrayBuffer()) },
  );
  const sha = createHash("sha256").update(fs.readFileSync(jpg)).digest("hex");
  ready.push({
    firm: body.code,
    name: body.firm_name,
    slug,
    version: body.version,
    hello: body.email.greeting,
    args: {
      to: [body.email.to],
      subject: body.email.subject,
      body: body.email.text,
      htmlBody: body.email.html,
      attachments: [
        { content: `sha256:${sha}:${jpg}`, filename: "design-a.jpg", mimeType: "image/jpeg", inline: true },
      ],
    },
  });
  console.log(`준비  ${body.firm_name} | ${body.email.greeting} | ${body.email.to}`);
}

if (ready.length > 0) {
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const file = path.join(mailDir, `first-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(ready, null, 1));
  console.log(`\n${ready.length}통 준비: ${file}`);
}
console.log(`보류 ${held}곳`);
