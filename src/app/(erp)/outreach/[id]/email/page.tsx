import Link from "next/link";
import { notFound } from "next/navigation";

import { AppShell } from "@/components/erp/app-shell";
import { PageHeader } from "@/components/erp/page-header";
import { getAuthedSupabase } from "@/lib/erp-data";
import { designImageUrl } from "@/lib/outreach-email";
import { getFirstEmail } from "@/lib/outreach-email-server";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function FirstEmailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, user } = await getAuthedSupabase(`/outreach/${id}/email`);
  const result = await getFirstEmail(supabase, { id }, designImageUrl);
  if (!result) notFound();

  const { item, holds, email } = result;
  const inGmail = `https://mail.google.com/mail/?authuser=hello@visualsquare.com#search/${encodeURIComponent(
    `to:${item.email} (in:drafts OR in:scheduled OR in:sent)`,
  )}`;

  return (
    <AppShell userEmail={user.email ?? "Staff"} activePath="/outreach">
      <PageHeader
        title="1차 메일 미리보기"
        description={`${item.firm_name}에 보낼 첫 메일입니다. 이 화면은 메일을 보내거나 기록하지 않고, 이미 Gmail에 만들었거나 예약한 메일은 바꾸지 않습니다.`}
        actions={
          <Link href="/outreach" className="ui-button ui-button-secondary font-semibold!">
            제안 현황으로
          </Link>
        }
      />

      <div className="space-y-8 break-keep text-sm">
        {holds.length > 0 ? (
          <section
            aria-labelledby="holds"
            className="ui-card border-[#d8c2bd] bg-[#fff8f6] p-5"
          >
            <h2 id="holds" className="font-semibold text-[#8A1F1F]">
              발송 보류
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 leading-6">
              {holds.map((hold) => (
                <li key={hold}>{hold}</li>
              ))}
            </ul>
          </section>
        ) : (
          <section aria-labelledby="ready" className="ui-card p-5">
            <h2 id="ready" className="font-semibold text-[var(--success)]">
              자동 확인을 모두 통과했습니다
            </h2>
            <p className="mt-2 leading-6 text-[var(--muted)]">
              보내기 전에 사람이 볼 것: 인사말의 이름이 맞는지, 아래 그림이 이 업체의
              Design A인지, Gmail에 같은 주소로 만들거나 예약한 메일이 없는지.
            </p>
            <a
              href={inGmail}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-button ui-button-secondary mt-4 font-semibold!"
            >
              Gmail에서 이 주소 찾기
            </a>
          </section>
        )}

        {email ? (
          <>
            <dl className="ui-card grid gap-x-4 gap-y-3 p-5 sm:grid-cols-[6rem_minmax(0,1fr)]">
              <dt className="text-[var(--muted)]">받는 사람</dt>
              <dd className="break-all">{item.email ?? "없음"}</dd>
              <dt className="text-[var(--muted)]">제목</dt>
              <dd className="font-medium">{email.subject}</dd>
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
            </dl>

            <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_auto]">
              <Preview title="컴퓨터" html={email.html} width={680} />
              <Preview title="휴대폰" html={email.html} width={375} />
            </div>

            <details className="ui-card p-5">
              <summary className="cursor-pointer font-semibold">
                일반 텍스트 버전
              </summary>
              <pre className="mt-4 whitespace-pre-wrap break-words font-sans leading-6">
                {email.text}
              </pre>
            </details>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

/** The sandbox keeps links inert, so looking here never counts as a visit. */
function Preview({
  title,
  html,
  width,
}: {
  title: string;
  html: string;
  width: number;
}) {
  return (
    <section className="min-w-0">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <iframe
        title={`${title} 메일 미리보기`}
        sandbox=""
        srcDoc={`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><base target="_blank"><body style="margin:16px;background:#fff">${html}`}
        style={{ width }}
        className="h-[1040px] max-w-full border border-[var(--border)] bg-white"
      />
    </section>
  );
}
