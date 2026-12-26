import { AppShell } from "@/components/erp/app-shell";
import { CardPeriodPicker, CardStats } from "@/components/erp/card-stats";
import { PageHeader } from "@/components/erp/page-header";
import { buildCardReport, getCardSums, readCardPeriod } from "@/lib/card-stats";
import { getAuthedSupabase } from "@/lib/erp-data";

export const dynamic = "force-dynamic";

export default async function CardsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const { user } = await getAuthedSupabase("/cards");
  const period = readCardPeriod((await searchParams).days);
  const sums = await getCardSums();

  return (
    <AppShell userEmail={user.email ?? "Staff"} activePath="/cards">
      <PageHeader
        title="카드 현황"
        description="card.visualsquare.com의 사용량과 찾아온 경로입니다. 화면을 열 때마다 최신 숫자를 읽어 옵니다."
        actions={<CardPeriodPicker period={period} />}
      />
      {sums ? (
        <CardStats report={buildCardReport(sums, period, new Date())} />
      ) : (
        <div className="ui-card border-[#d8c2bd] bg-[#fff8f6] p-6 text-sm leading-6">
          카드 사이트에서 숫자를 읽지 못했습니다. 잠시 뒤 새로고침해 주세요.
        </div>
      )}
    </AppShell>
  );
}
