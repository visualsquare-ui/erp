// Lists what has been approved in the ERP. It changes, sends and schedules nothing:
//   node scripts/outreach-gmail/approved.mjs
// Designs: whose proposal page may be built, and what has to be corrected first.
// Mail: only the firms named here may be scheduled in Gmail today. Each one is checked
// again at this moment, since a firm may have looked, answered or moved since.
// Right after scheduling one in Gmail, note it here, or it is listed again:
//   node scripts/outreach-gmail/approved.mjs --scheduled <slug> <kind> 2027-01-05T09:00:00-05:00
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const erp = process.env.OUTREACH_ERP_URL ?? "https://erp.visualsquare.com";
const secret =
  process.env.OUTREACH_SYNC_SECRET ??
  fs
    .readFileSync(path.join(os.homedir(), ".config/visualsquare/outreach-secret"), "utf8")
    .trim();

async function ask(route, body) {
  const response = await fetch(`${erp}/api/outreach/${route}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${secret}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? `ERP 응답 ${response.status}`);
  return answer;
}

if (process.argv[2] === "--scheduled") {
  const [slug, kind, scheduled_for] = process.argv.slice(3);
  await ask("approvals", { slug, kind, scheduled_for });
  console.log(`예약됨으로 적음: ${slug} | ${kind} | ${scheduled_for}`);
  process.exit(0);
}

const { today, build, changes, send } = await ask("approvals");
console.log(`제안서를 만들어도 되는 곳 ${build.length}`);
for (const row of build) console.log(`  ${row.code} | ${row.firm}`);
console.log(`시안을 고쳐야 하는 곳 ${changes.length}`);
for (const row of changes) console.log(`  ${row.code} | ${row.firm} | ${row.note}`);

const lines = [];
let ready = 0;
// A few at a time: every check opens the firm's proposal page.
for (let i = 0; i < send.length; i += 5)
  lines.push(
    ...(await Promise.all(
      send.slice(i, i + 5).map(async (row) => {
        const second = row.kind.startsWith("second_");
        try {
          const now = await ask(
            `${second ? "second" : "first"}-email?slug=${encodeURIComponent(row.slug)}`,
          );
          const reasons = [...now.holds];
          if (second && `second_${now.kind}` !== row.kind)
            reasons.push("승인 뒤에 메일 종류가 바뀌었습니다");
          if (reasons.length === 0 && now.email?.to !== row.to)
            reasons.push("승인 뒤에 이메일 주소가 바뀌었습니다");
          if (reasons.length > 0) return `  보류  ${row.firm}: ${reasons.join(" / ")}`;
          ready += 1;
          return `  가능  ${row.kind} | ${row.slug} | ${row.firm} | ${row.to}`;
        } catch (error) {
          return `  보류  ${row.firm}: ${error.message}`;
        }
      }),
    )),
  );
console.log(`오늘(${today}) 예약해도 되는 메일 ${ready}`);
for (const line of lines) console.log(line);
