import Link from "next/link";

import { AppShell } from "@/components/erp/app-shell";
import { OutreachBoard } from "@/components/erp/outreach-board";
import { PageHeader } from "@/components/erp/page-header";
import { getOutreachPageData } from "@/lib/erp-data";
import { readApprovals } from "@/lib/outreach-approvals";

export const dynamic = "force-dynamic";

export default async function OutreachPage() {
  const { user, items, setupError } = await getOutreachPageData();

  const { designs, sends } = readApprovals(items);
  const waiting =
    designs.filter(({ state }) => state === "waiting").length +
    sends.filter(({ approval }) => !approval).length;

  return (
    <AppShell userEmail={user.email ?? "Staff"} activePath="/outreach">
      <PageHeader
        title="제안 현황"
        description="먼저 연락한 업체의 시안과 진행 상황입니다. 발송, 열람, 답장은 자동으로 기록됩니다. 열람은 어느 업체의 링크가 열렸는지를 뜻하고, 누가 열었는지는 알 수 없습니다."
        actions={
          <Link href="/outreach/approvals" className="ui-button font-semibold!">
            승인할 것 {waiting}
          </Link>
        }
      />
      {setupError ? (
        <div className="ui-card border-[#d8c2bd] bg-[#fff8f6] p-6 text-sm leading-6">
          {setupError}
        </div>
      ) : (
        <OutreachBoard items={items} now={new Date().toISOString()} />
      )}
    </AppShell>
  );
}
