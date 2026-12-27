import Link from "next/link";
import { notFound } from "next/navigation";

import { AppShell } from "@/components/erp/app-shell";
import { EmailHolds, EmailPreview, gmailSearchUrl } from "@/components/erp/outreach-email-preview";
import { PageHeader } from "@/components/erp/page-header";
import { getAuthedSupabase } from "@/lib/erp-data";
import { FOLLOW_UP_LABELS } from "@/lib/outreach";
import { designImageUrl } from "@/lib/outreach-email";
import { getSecondEmail } from "@/lib/outreach-email-server";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function SecondEmailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, user } = await getAuthedSupabase(`/outreach/${id}/second-email`);
  const result = await getSecondEmail(supabase, { id }, designImageUrl);
  if (!result) notFound();

  const { item, holds, followUp, email, design } = result;

  return (
    <AppShell userEmail={user.email ?? "Staff"} activePath="/outreach">
      <PageHeader
        title="2차 메일 미리보기"
        description={`${item.firm_name}에 보낼 두 번째 메일입니다. 이 화면은 메일을 보내거나 기록하지 않습니다. 보내는 날까지 열람 기록이 바뀌면 메일 종류도 바뀝니다.`}
        actions={
          <Link href="/outreach" className="ui-button ui-button-secondary font-semibold!">
            제안 현황으로
          </Link>
        }
      />

      <div className="space-y-8 break-keep text-sm">
        {holds.length > 0 ? (
          <EmailHolds holds={holds} />
        ) : (
          <section aria-labelledby="ready" className="ui-card p-5">
            <h2 id="ready" className="font-semibold text-[var(--success)]">
              자동 확인을 모두 통과했습니다
            </h2>
            <p className="mt-2 leading-6 text-[var(--muted)]">
              보내기 전에 사람이 볼 것: 인사말의 이름이 맞는지, 전화나 다른 주소로 이미
              연락이 오지 않았는지, Gmail에 같은 주소로 만든 메일이 없는지.
            </p>
            <a
              href={gmailSearchUrl(item.email)}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-button ui-button-secondary mt-4 font-semibold!"
            >
              Gmail에서 이 주소 찾기
            </a>
          </section>
        )}

        {followUp && email ? (
          <>
            <dl className="ui-card grid gap-x-4 gap-y-3 p-5 sm:grid-cols-[6rem_minmax(0,1fr)]">
              <dt className="text-[var(--muted)]">종류</dt>
              <dd className="font-medium">
                {FOLLOW_UP_LABELS[followUp.kind]}
                {design ? `, Design ${design.toUpperCase()}를 보여 줍니다` : ", 어느 안이 좋은지 묻습니다"}
              </dd>
              <dt className="text-[var(--muted)]">보내는 날</dt>
              <dd className="tabular-nums">{followUp.due}부터, 오전 10시</dd>
              <dt className="text-[var(--muted)]">받는 사람</dt>
              <dd className="break-all">{item.email ?? "없음"}</dd>
              <dt className="text-[var(--muted)]">제목</dt>
              <dd className="font-medium">
                {email.subject ?? "Re: 1차 메일의 제목 그대로 (1차 메일에 이어지는 답장)"}
              </dd>
              <dt className="text-[var(--muted)]">링크</dt>
              <dd className="break-all">
                {email.url}{" "}
                <a
                  href={`${email.url}&me=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="whitespace-nowrap font-semibold! text-[var(--coral-strong)]! underline! underline-offset-4"
                >
                  기록 없이 열어 보기
                </a>
              </dd>
              {followUp.kind === "a" ? (
                <>
                  <dt className="text-[var(--muted)]">답할 때</dt>
                  <dd>
                    안을 섞어 달라는 요청은 $500에 포함되고, 두 번의 수정 안에서 합니다.
                  </dd>
                </>
              ) : null}
            </dl>

            <EmailPreview html={email.html} text={email.text} />
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
