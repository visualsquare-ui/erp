import Link from "next/link";

import { AppShell } from "@/components/erp/app-shell";
import { OutreachApprovals } from "@/components/erp/outreach-approvals";
import { PageHeader } from "@/components/erp/page-header";
import { getOutreachPageData } from "@/lib/erp-data";
import { readApprovals } from "@/lib/outreach-approvals";
import { REGIONS } from "@/lib/outreach-regions";

export const dynamic = "force-dynamic";

export default async function OutreachApprovalsPage() {
  const { user, items, setupError } = await getOutreachPageData("/outreach/approvals");

  return (
    <AppShell userEmail={user.email ?? "Staff"} activePath="/outreach">
      <PageHeader
        title="승인"
        description="시안을 먼저 승인하고, 메일은 보내기 전에 따로 승인합니다. 여기서 승인해도 메일이 나가거나 예약되지 않습니다."
        actions={
          <Link href="/outreach" className="ui-button ui-button-secondary font-semibold!">
            제안 현황으로
          </Link>
        }
      />
      {setupError ? (
        <div className="ui-card border-[#d8c2bd] bg-[#fff8f6] p-6 text-sm leading-6">
          {setupError}
        </div>
      ) : (
        <OutreachApprovals
          {...readApprovals(items)}
          region={REGIONS.find((region) => region.open)!}
        />
      )}
    </AppShell>
  );
}
