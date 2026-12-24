"use client";

import { ArrowUpRight, ChevronDown, Mail, Search } from "lucide-react";
import { useState } from "react";

import {
  convertOutreachAction,
  markOutreachPageDownAction,
  updateOutreachAction,
} from "@/app/(erp)/actions";
import {
  getFollowUpDate,
  getLastActivity,
  getOutreachStage,
  getOutreachTask,
  type OutreachEventRow,
  type OutreachItem,
  type OutreachStage,
} from "@/lib/outreach";

const stages: { value: OutreachStage; label: string; tone: string }[] = [
  { value: "making", label: "제작 중", tone: "border-dashed border-[var(--border-strong)] bg-white text-[var(--muted)]" },
  { value: "ready", label: "준비됨", tone: "border-[var(--border-strong)] bg-white text-[var(--muted)]" },
  { value: "sent", label: "보냄", tone: "border-[var(--border-strong)] bg-[#F4F2EE] text-[var(--foreground)]" },
  { value: "viewed", label: "열어봄", tone: "border-[var(--info)]/30 bg-[#EDF5FA] text-[var(--info)]" },
  { value: "replied", label: "답장 옴", tone: "border-[var(--coral)]/35 bg-[var(--coral-quiet)] text-[var(--coral-strong)]" },
  { value: "bounced", label: "반송", tone: "border-[#8A1F1F]/25 bg-[#F8E8E8] text-[#8A1F1F]" },
  { value: "won", label: "계약", tone: "border-transparent bg-[var(--success)] text-white" },
  { value: "lost", label: "거절", tone: "border-[#8A1F1F]/25 bg-[#F8E8E8] text-[#8A1F1F]" },
  { value: "on_hold", label: "보류", tone: "border-[var(--warning)]/30 bg-[#FFF7DE] text-[var(--warning)]" },
];

const eventLabels: Record<OutreachEventRow["kind"], string> = {
  sent: "메일 보냄",
  reply: "답장 옴",
  auto_reply: "자동 응답 옴",
  bounce: "메일 반송됨",
  view: "제안서 열어봄",
};

// en-US digits only: Korean day periods differ between Node and browsers.
const date = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "numeric",
  day: "numeric",
});
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const day = (value: string | null) => (value ? date.format(new Date(value)) : "-");

/** `me` tells the page that this browser is ours, so our visits are not counted. */
const proposalUrl = (slug: string, design = "") =>
  `https://visualsquare.com/proposals/${slug}${design ? `/${design}/index.html` : ""}?me=1`;

/** Opens the draft or the conversation with this office in the hello@ mailbox. */
const gmailUrl = (email: string, draft: boolean) =>
  `https://mail.google.com/mail/?authuser=hello@visualsquare.com#search/${encodeURIComponent(
    draft ? `in:drafts to:${email}` : `from:${email} OR to:${email}`,
  )}`;

export function OutreachBoard({
  items,
  now,
}: {
  items: OutreachItem[];
  now: string;
}) {
  const [stage, setStage] = useState<OutreachStage | "all">("all");
  const [query, setQuery] = useState("");
  const today = new Date(now);
  const rows = items.map((item) => ({
    item,
    stage: getOutreachStage(item),
    task: getOutreachTask(item, today),
  }));
  const words = query.trim().toLowerCase();
  const shown = rows.filter(
    (row) =>
      (stage === "all" || row.stage === stage) &&
      [row.item.firm_name, row.item.contact_name, row.item.email, row.item.city, row.item.trade, row.item.memo]
        .join(" ")
        .toLowerCase()
        .includes(words),
  );
  const groups = [
    {
      label: "지금 할 일",
      rows: shown
        .filter((row) => row.task)
        .sort((a, b) => Number(b.task?.urgent) - Number(a.task?.urgent)),
    },
    {
      label: "답을 기다리는 중",
      rows: shown
        .filter((row) => !row.task && !row.item.outcome && row.stage !== "making")
        .sort((a, b) => getLastActivity(b.item) - getLastActivity(a.item)),
    },
    {
      label: "제작 중",
      rows: shown.filter((row) => row.stage === "making"),
    },
    {
      label: "보류와 종료",
      rows: shown
        .filter((row) => !row.task && row.item.outcome)
        .sort((a, b) =>
          (b.item.outcome_at ?? "").localeCompare(a.item.outcome_at ?? ""),
        ),
    },
  ].filter((group) => group.rows.length > 0);
  const filters = [
    { value: "all" as const, label: "전체", count: rows.length },
    ...stages.map(({ value, label }) => ({
      value,
      label,
      count: rows.filter((row) => row.stage === value).length,
    })),
  ].filter(({ value, count }) => count > 0 || value === "all" || value === stage);

  return (
    <section className="break-keep">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="단계로 거르기">
          {filters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={stage === filter.value}
              onClick={() => setStage(filter.value)}
              className={`inline-flex min-h-10 items-center gap-2 border px-3 text-sm! font-semibold! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)] ${
                stage === filter.value
                  ? "border-[var(--coral)] bg-[var(--coral-quiet)] text-[var(--coral-strong)]"
                  : "border-[var(--border)] bg-white text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              {filter.label}
              <span className="tabular-nums">{filter.count}</span>
            </button>
          ))}
        </div>
        <label className="relative block md:w-64">
          <span className="sr-only">업체 찾기</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
          <input
            className="ui-input pl-9!"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="업체, 이메일, 지역"
          />
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="ui-card p-6 text-sm text-[var(--muted)]">
          {items.length === 0
            ? "아직 등록된 제안이 없습니다. 제안서를 올리면 여기에 나타납니다."
            : "조건에 맞는 업체가 없습니다."}
        </p>
      ) : (
        <div className="space-y-8">
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h2 className="mb-3 text-lg font-semibold">
                {group.label}{" "}
                <span className="tabular-nums text-[var(--muted)]">
                  {group.rows.length}
                </span>
              </h2>
              <div className="ui-card">
                <div className="hidden grid-cols-[minmax(0,1fr)_6rem_5rem_7rem_12rem_2rem] gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-xs font-bold text-[var(--muted)] lg:grid">
                  <span>업체</span>
                  <span>단계</span>
                  <span>보낸 날</span>
                  <span>열람</span>
                  <span>다음 할 일</span>
                </div>
                {group.rows.map((row) => (
                  <OutreachRow key={row.item.id} {...row} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function OutreachRow({
  item,
  stage,
  task,
}: {
  item: OutreachItem;
  stage: OutreachStage;
  task: ReturnType<typeof getOutreachTask>;
}) {
  const badge = stages.find((option) => option.value === stage)!;
  const followUp = getFollowUpDate(item);
  const views =
    item.view_count > 0 || item.viewed_designs.length > 0
      ? [
          item.view_count > 0 ? `${item.view_count}번` : null,
          item.viewed_designs.length > 0
            ? `${item.viewed_designs.map((design) => design.toUpperCase()).join(", ")}안`
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null;

  return (
    <details className="group border-b border-[var(--border)] last:border-b-0">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-4 hover:bg-[#FAF9F8] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--coral)] lg:grid-cols-[minmax(0,1fr)_6rem_5rem_7rem_12rem_2rem] [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-semibold">{item.firm_name}</span>
          <span className="block text-sm text-[var(--muted)]">
            {[item.trade, item.city].filter(Boolean).join(", ")}
          </span>
        </span>
        <span className="justify-self-end lg:justify-self-start">
          <span className={`inline-flex h-6 items-center whitespace-nowrap border px-2 text-xs font-semibold ${badge.tone}`}>
            {badge.label}
          </span>
        </span>
        <span className={`col-start-1 row-start-2 text-sm tabular-nums lg:col-start-auto lg:row-start-auto ${item.last_sent_at ? "" : "hidden lg:block"}`}>
          <span className="text-[var(--muted)] lg:hidden">보냄 </span>
          {day(item.last_sent_at)}
          {item.sent_count > 1 ? ` (${item.sent_count}통)` : ""}
        </span>
        <span className={`col-start-2 row-start-2 text-right text-sm tabular-nums lg:col-start-auto lg:row-start-auto lg:text-left ${views ? "" : "hidden lg:block"}`}>
          <span className="text-[var(--muted)] lg:hidden">열람 </span>
          {views ?? "-"}
        </span>
        <span className={`col-start-1 row-start-3 text-sm lg:col-start-auto lg:row-start-auto ${task?.urgent ? "font-semibold text-[var(--coral-strong)]" : task ? "" : "text-[var(--muted)]"}`}>
          {task?.label ?? (followUp ? `${day(followUp)} 후속 메일` : stage === "making" ? "제안서 올라가면 보내기" : item.outcome ? "-" : "답 기다리기")}
        </span>
        <ChevronDown className="col-start-2 row-start-3 h-4 w-4 justify-self-end lg:col-start-auto lg:row-start-auto text-[var(--muted)] transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>

      <div className="grid gap-x-10 gap-y-8 border-t border-[var(--border)] px-5 pb-8 pt-6 text-sm lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,16rem)]">
        <section>
          <PanelTitle>연락처</PanelTitle>
          <p className="font-medium">{item.contact_name ?? "담당자 모름"}</p>
          <p className="mt-1 break-all text-[var(--muted)]">
            {item.email ?? "이메일 주소 없음"}
          </p>
          {item.website ? (
            <p className="mt-1">
              <Outside href={`http://${item.website}/`} label={`지금 사이트 ${item.website}`}>
                {item.website}
              </Outside>
            </p>
          ) : null}
          {item.email && stage !== "making" ? (
            <a
              href={gmailUrl(item.email, stage === "ready")}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-button ui-button-secondary mt-5 gap-2 font-semibold!"
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              {stage === "ready" ? "Gmail 초안 열기" : "Gmail 대화 보기"}
            </a>
          ) : null}
        </section>

        <div className="min-w-0 space-y-8">
          <section>
            <PanelTitle
              action={
                item.slug && !item.page_down_at ? (
                  <Outside href={proposalUrl(item.slug)}>제안서 보기</Outside>
                ) : null
              }
            >
              시안
            </PanelTitle>
            {!item.slug ? (
              <p className="text-[var(--muted)]">제안서를 아직 올리지 않았습니다.</p>
            ) : item.page_down_at ? (
              <p className="text-[var(--muted)]">{day(item.page_down_at)}에 내렸습니다.</p>
            ) : (
              <ul className="grid grid-cols-3 gap-3">
                {["a", "b", "c"].map((design) => (
                  <li key={design}>
                    <a
                      href={proposalUrl(item.slug!, design)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group/design block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--coral)]"
                    >
                      {/* The proposal page already serves this small screenshot. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`https://visualsquare.com/proposals/${item.slug}/img/${design}-desk.webp`}
                        alt=""
                        width={1440}
                        height={1000}
                        loading="lazy"
                        className="aspect-[36/25] w-full border border-[var(--border)] bg-[var(--border)]/40 object-cover object-top transition-colors group-hover/design:border-[var(--foreground)]"
                      />
                      <span className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
                        <span className="font-medium group-hover/design:text-[var(--coral-strong)]">
                          {design.toUpperCase()}안
                        </span>
                        {item.viewed_designs.includes(design) ? (
                          <span className="text-xs text-[var(--info)]">열어봄</span>
                        ) : null}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <PanelTitle>기록</PanelTitle>
            <ol className="space-y-2.5">
              {item.events.map((event) => (
                <Record key={event.id} at={event.occurred_at} snippet={event.snippet}>
                  {event.kind === "view" && event.page && event.page !== "proposal"
                    ? `${event.page.toUpperCase()}안 열어봄`
                    : eventLabels[event.kind]}
                </Record>
              ))}
              <Record at={item.created_at}>제안 등록</Record>
            </ol>
          </section>
        </div>

        <section>
          <PanelTitle>진행 관리</PanelTitle>
          <form action={updateOutreachAction} className="space-y-4">
            <input type="hidden" name="proposal_id" value={item.id} />
            <label className="block space-y-1.5">
              <span className="block text-[var(--muted)]">결과</span>
              <select
                key={item.outcome}
                className="ui-input"
                name="outcome"
                defaultValue={item.outcome ?? ""}
              >
                <option value="">진행 중</option>
                <option value="won">계약</option>
                <option value="lost">거절</option>
                <option value="on_hold">보류</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="block text-[var(--muted)]">메모</span>
              <textarea
                className="ui-input block min-h-24! resize-y"
                name="memo"
                defaultValue={item.memo ?? ""}
              />
            </label>
            <button className="ui-button ui-button-secondary font-semibold!">저장</button>
          </form>
          {stage === "won" && !item.converted_client_id ? (
            <form action={convertOutreachAction} className="mt-6">
              <input type="hidden" name="proposal_id" value={item.id} />
              <button className="ui-button w-full">고객과 Job 만들기</button>
            </form>
          ) : null}
          {stage === "lost" && item.slug && !item.page_down_at ? (
            <form action={markOutreachPageDownAction} className="mt-6">
              <input type="hidden" name="proposal_id" value={item.id} />
              <button className="ui-button w-full">제안서를 내렸음</button>
            </form>
          ) : null}
        </section>
      </div>
    </details>
  );
}

function PanelTitle({
  action,
  children,
}: {
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex min-h-6 items-baseline justify-between gap-4">
      <h3 className="font-semibold">{children}</h3>
      {action}
    </div>
  );
}

function Record({
  at,
  snippet,
  children,
}: {
  at: string;
  snippet?: string | null;
  children: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3">
      <time dateTime={at} className="tabular-nums text-[var(--muted)]">
        {day(at)} {clock.format(new Date(at))}
      </time>
      <div>
        {children}
        {snippet ? (
          <p className="mt-1 break-words leading-6 text-[var(--muted)]">{snippet}</p>
        ) : null}
      </div>
    </li>
  );
}

function Outside({
  href,
  label,
  children,
}: {
  href: string;
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="inline-flex items-center gap-1 break-all underline-offset-4 hover:text-[var(--coral-strong)]! hover:underline! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)]"
    >
      {children}
      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
    </a>
  );
}
