"use client";

import Link from "next/link";
import { useState } from "react";
import { useFormStatus } from "react-dom";

import {
  approveOutreachSendAction,
  cancelOutreachApprovalAction,
  decideOutreachDesignAction,
} from "@/app/(erp)/actions";
import {
  reviewDesignUrl,
  SEND_KINDS,
  type Approvals,
  type SendKind,
} from "@/lib/outreach-approvals";
import type { OutreachRegion } from "@/lib/outreach-regions";

type DesignRow = Approvals["designs"][number];
type SendRow = Approvals["sends"][number];

const dueDay = (value: string) => value.slice(5).split("-").map(Number).join("/");
const at = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "numeric",
  day: "numeric",
});
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const keyOf = (row: SendRow) => `${row.id}:${row.kind}:${row.to}`;
const previewUrl = (row: SendRow) =>
  `/outreach/${row.id}/${row.kind === "first" ? "email" : "second-email"}`;

export function OutreachApprovals({
  today,
  sentToday,
  designs,
  sends,
  region,
}: Approvals & { region: OutreachRegion }) {
  const waiting = designs.filter((row) => row.state === "waiting");
  const changes = designs.filter((row) => row.state === "changes");
  const building = designs.filter((row) => row.state === "approved");
  const approved = sends.filter((row) => row.approval);
  const open = sends.filter((row) => !row.approval);

  return (
    <div className="space-y-12 break-keep text-sm">
      <section aria-labelledby="designs">
        <Title id="designs" count={waiting.length}>시안 승인</Title>
        {waiting.length === 0 ? (
          <Empty>볼 시안이 없습니다. 새 시안을 검토 주소에 올리면 여기에 나타납니다.</Empty>
        ) : (
          <div className="space-y-6">
            {waiting.map((row) => (
              <DesignCard key={row.id} row={row} />
            ))}
          </div>
        )}
        {changes.length > 0 ? (
          <Rows title="고치는 중">
            {changes.map((row) => (
              <Line key={row.id} firm={row.firm} about={row.approval?.note ?? ""}>
                <Cancel id={row.approval!.id}>요청 취소</Cancel>
              </Line>
            ))}
          </Rows>
        ) : null}
        {building.length > 0 ? (
          <Rows title="승인됨, 제안서 만들 차례">
            {building.map((row) => (
              <Line key={row.id} firm={row.firm} about={row.about}>
                <Cancel id={row.approval!.id}>승인 취소</Cancel>
              </Line>
            ))}
          </Rows>
        ) : null}
      </section>

      <section aria-labelledby="sends">
        <Title id="sends" count={open.length}>발송 승인</Title>
        <p className="-mt-1 mb-4 leading-6 text-[var(--muted)]">
          {region.label}, {region.timeZoneLabel}. 하루 한도는 1차와 2차를 합쳐{" "}
          {region.dailyLimit}통이고 오늘 {sentToday}통을 보냈습니다. Gmail에 이미 예약한
          메일은 실제로 나간 뒤에 이 숫자에 들어갑니다.
        </p>
        <SendForm rows={open} today={today} room={region.dailyLimit - sentToday - approved.length} />
        {approved.length > 0 ? (
          <Rows title={`승인됨, 발송 대기 ${approved.length}`}>
            <li className="px-5 py-3 leading-6 text-[var(--muted)]">
              여기에서 승인을 취소해도 Gmail 예약은 그대로 남습니다. 이미 예약된 메일은
              Gmail에서도 취소해야 나가지 않습니다.
            </li>
            {approved.map((row) => (
              <Line
                key={row.id}
                firm={row.firm}
                about={[
                  SEND_KINDS[row.kind],
                  row.scheduled
                    ? `Gmail 예약 ${clock.format(new Date(row.scheduled.scheduled_for!))}`
                    : row.due
                      ? `${dueDay(row.due)}부터`
                      : null,
                  row.approval!.note,
                  `${at.format(new Date(row.approval!.decided_at))} ${row.approval!.decided_by}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                holds={row.holds}
              >
                <Link href={previewUrl(row)} prefetch={false} className={linkStyle}>
                  메일 보기
                </Link>
                <Cancel id={row.approval!.id}>승인 취소</Cancel>
              </Line>
            ))}
          </Rows>
        ) : null}
      </section>
    </div>
  );
}

function DesignCard({ row }: { row: DesignRow }) {
  return (
    <article className="ui-card p-5">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div>
          <h3 className="text-base font-semibold">{row.firm}</h3>
          <p className="text-[var(--muted)]">{row.about}</p>
        </div>
        {row.website ? (
          <a href={`http://${row.website}/`} target="_blank" rel="noopener noreferrer" className={linkStyle}>
            지금 사이트
          </a>
        ) : null}
      </header>
      {row.approval?.note ? (
        <p className="mb-4 bg-[var(--coral-quiet)] px-4 py-3 leading-6">
          지난 수정 요청: {row.approval.note}
        </p>
      ) : null}
      <ul className="grid gap-4 md:grid-cols-3">
        {row.folders.map((folder, index) => {
          const name = `${"ABC"[index]}안`;
          return (
            <li key={folder}>
              <a
                href={reviewDesignUrl(row.code, folder)}
                target="_blank"
                rel="noopener noreferrer"
                className="block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--coral)]"
              >
                {/* The live design at computer width, shown at a quarter of its size. */}
                <span className="block aspect-[16/10] overflow-hidden border border-[var(--border)] bg-white">
                  <iframe
                    src={reviewDesignUrl(row.code, folder)}
                    title={`${row.firm} ${name} 첫 화면`}
                    loading="lazy"
                    sandbox="allow-scripts allow-same-origin"
                    tabIndex={-1}
                    className="pointer-events-none h-[400%] w-[400%] origin-top-left scale-25 border-0"
                  />
                </span>
                <span className="mt-2 block font-medium underline underline-offset-4">
                  {name} 크게 보기
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      <div className="mt-5 flex flex-wrap items-start gap-3">
        <form action={decideOutreachDesignAction}>
          <input type="hidden" name="proposal_id" value={row.id} />
          <input type="hidden" name="decision" value="approved" />
          <Submit>시안 승인</Submit>
        </form>
        <details className="min-w-0 flex-1 basis-64">
          <summary className="ui-button ui-button-secondary w-fit cursor-pointer list-none font-semibold! [&::-webkit-details-marker]:hidden">
            수정 요청
          </summary>
          <form action={decideOutreachDesignAction} className="mt-3 max-w-xl space-y-3">
            <input type="hidden" name="proposal_id" value={row.id} />
            <input type="hidden" name="decision" value="changes" />
            <label className="block space-y-1.5">
              <span className="block text-[var(--muted)]">고칠 내용</span>
              <textarea name="note" required maxLength={1000} className="ui-input block min-h-24! resize-y" />
            </label>
            <Submit secondary>요청 저장</Submit>
          </form>
        </details>
      </div>
    </article>
  );
}

function SendForm({ rows, today, room }: { rows: SendRow[]; today: string; room: number }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const ready = rows.filter((row) => row.holds.length === 0);
  const held = rows.filter((row) => row.holds.length > 0);
  // Rows that left the list since they were ticked must not count.
  const chosen = ready.filter((row) => picked.has(keyOf(row)));
  const toggle = (keys: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const key of keys) if (on) next.add(key); else next.delete(key);
      return next;
    });

  if (rows.length === 0) return <Empty>승인할 메일이 없습니다.</Empty>;
  return (
    <>
      {ready.length > 0 ? (
        <form action={approveOutreachSendAction} className="ui-card">
          {(Object.keys(SEND_KINDS) as SendKind[]).map((kind) => {
            const group = ready.filter((row) => row.kind === kind);
            if (group.length === 0) return null;
            const keys = group.map(keyOf);
            const all = keys.every((key) => picked.has(key));
            return (
              <fieldset key={kind} className="min-w-0 border-b border-[var(--border)]">
                <legend className="sr-only">{SEND_KINDS[kind]}</legend>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 bg-[var(--surface)] px-5 font-semibold">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={(event) => toggle(keys, event.target.checked)}
                    className={boxStyle}
                  />
                  {SEND_KINDS[kind]} <span className="tabular-nums text-[var(--muted)]">{group.length}</span>
                  <span className="sr-only">모두 선택</span>
                </label>
                {group.map((row) => (
                  <div key={row.id} className="flex items-center gap-4 border-t border-[var(--border)] px-5">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3">
                      <input
                        type="checkbox"
                        name="send"
                        value={keyOf(row)}
                        checked={picked.has(keyOf(row))}
                        onChange={(event) => toggle([keyOf(row)], event.target.checked)}
                        className={boxStyle}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{row.firm}</span>
                        <span className="block break-words text-[var(--muted)]">
                          {[row.about, row.to, row.due && row.due > today ? `${dueDay(row.due)}부터` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                        {row.changed ? (
                          <span className="block font-medium text-[var(--info)]">
                            승인 뒤에 시안을 봐서 메일 종류가 바뀌었습니다
                          </span>
                        ) : null}
                      </span>
                    </label>
                    <Link href={previewUrl(row)} prefetch={false} className={linkStyle}>
                      메일 보기
                    </Link>
                  </div>
                ))}
              </fieldset>
            );
          })}
          <div className="sticky bottom-0 -mt-px flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border)] bg-white px-5 py-4">
            <Submit disabled={chosen.length === 0}>
              {chosen.length > 0 ? `${chosen.length}곳 발송 승인` : "업체를 선택하세요"}
            </Submit>
            {chosen.length > room ? (
              <p role="status" className="font-medium text-[var(--warning)]">
                오늘 남은 한도 {Math.max(0, room)}통을 넘습니다. 며칠에 나눠 보내야 합니다.
              </p>
            ) : null}
          </div>
        </form>
      ) : null}
      {held.length > 0 ? (
        <Rows title={`먼저 확인할 곳 ${held.length}`}>
          {held.map((row) => (
            <Line key={row.id} firm={row.firm} about={SEND_KINDS[row.kind]} holds={row.holds}>
              {row.scheduled ? <Cancel id={row.scheduled.id}>승인 취소</Cancel> : null}
            </Line>
          ))}
        </Rows>
      ) : null}
    </>
  );
}

const boxStyle = "h-5 w-5 shrink-0 accent-[var(--coral)]";
const linkStyle =
  "inline-flex min-h-10 shrink-0 items-center font-semibold! underline! underline-offset-4 hover:text-[var(--coral-strong)]! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)]";

function Title({ id, count, children }: { id: string; count: number; children: React.ReactNode }) {
  return (
    <h2 id={id} className="mb-3 text-lg font-semibold">
      {children} <span className="tabular-nums text-[var(--muted)]">{count}</span>
    </h2>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="ui-card p-6 text-[var(--muted)]">{children}</p>
);

function Rows({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6" aria-label={title}>
      <h3 className="mb-2 font-semibold">{title}</h3>
      <ul className="ui-card divide-y divide-[var(--border)]">{children}</ul>
    </section>
  );
}

function Line({
  firm,
  about,
  holds = [],
  children,
}: {
  firm: string;
  about: string;
  holds?: string[];
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-medium">{firm}</p>
        <p className="break-words text-[var(--muted)]">{about}</p>
        {holds.map((hold) => (
          <p key={hold} className="text-[#8A1F1F]">{hold}</p>
        ))}
      </div>
      {children ? <div className="flex items-center gap-5">{children}</div> : null}
    </li>
  );
}

function Cancel({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <form action={cancelOutreachApprovalAction}>
      <input type="hidden" name="approval_id" value={id} />
      <button className={`${linkStyle} cursor-pointer text-[var(--muted)]`}>{children}</button>
    </form>
  );
}

function Submit({
  disabled,
  secondary,
  children,
}: {
  disabled?: boolean;
  secondary?: boolean;
  children: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      disabled={disabled || pending}
      className={`ui-button font-semibold! disabled:cursor-not-allowed disabled:opacity-50 ${secondary ? "ui-button-secondary" : ""}`}
    >
      {pending ? "저장 중" : children}
    </button>
  );
}
