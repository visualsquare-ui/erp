"use client";

import { ArrowDown, ArrowUp, ArrowUpRight, ChevronDown, ChevronsUpDown, Eye, Mail, Search } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";

import {
  blockOutreachAction,
  convertOutreachAction,
  markOutreachPageDownAction,
  releaseOutreachBlockAction,
  updateOutreachAction,
  updateOutreachMailingAction,
  updateOutreachPotentialAction,
} from "@/app/(erp)/actions";
import { newYorkDate } from "@/lib/business-days";
import {
  byPotential,
  FOLLOW_UP_LABELS,
  getFollowUp,
  getLastActivity,
  getOutreachStage,
  getOutreachTask,
  isRejected,
  looksDeclined,
  type OutreachEventRow,
  type OutreachItem,
  type OutreachStage,
  type PotentialOrder,
} from "@/lib/outreach";
import { getPageDesigns, isGift } from "@/lib/outreach-gifts";
import {
  FIELDS,
  formatSeconds,
  getField,
  summarizeReadings,
  type OutreachClick,
  type OutreachDevice,
  type OutreachField,
  type OutreachInterest,
  type OutreachReading,
  type OutreachSitting,
} from "@/lib/outreach-visits";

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

const interests: Record<OutreachInterest, { label: string; tone: string }> = {
  high: { label: "관심 높음", tone: "text-[var(--coral-strong)]" },
  some: { label: "관심 있음", tone: "text-[var(--info)]" },
  low: { label: "잠깐 봄", tone: "text-[var(--muted)]" },
};
const devices: Record<OutreachDevice, string> = {
  phone: "휴대폰",
  tablet: "태블릿",
  computer: "컴퓨터",
};
const clickLabels: Record<OutreachClick, string> = {
  call: "전화번호 누름",
  email: "이메일 답장 누름",
  decline: "페이지 내려 달라는 링크 누름",
  seo: "Seenu Tech 링크 누름",
};
const pageLabel = (page: string) =>
  page === "proposal" ? "제안서" : `${page.toUpperCase()}안`;

/** The facts behind an interest label, strongest first. */
const getReasons = (reading: OutreachReading) =>
  [
    ...reading.clicks.map((click) => clickLabels[click]),
    reading.days > 1
      ? `${reading.days}일에 걸쳐 봄`
      : reading.count > 1
        ? `${reading.count}번 봄`
        : null,
    reading.browsers > 1 ? `기기 ${reading.browsers}대에서 봄` : null,
    reading.designs.length > 0
      ? `${reading.designs.map(({ design }) => design.toUpperCase()).join(", ")}안 봄`
      : null,
    reading.sawPrice ? "가격까지 봄" : null,
    reading.seconds !== null ? `총 ${formatSeconds(reading.seconds)}` : null,
  ].filter((reason) => reason !== null);

const describeSitting = (sitting: OutreachSitting) =>
  [
    sitting.pages
      .map(({ page, seconds, paths }) =>
        [
          pageLabel(page),
          seconds === null ? null : formatSeconds(seconds),
          paths > 1 ? `(${paths}쪽)` : null,
        ]
          .filter(Boolean)
          .join(" "),
      )
      .join(", "),
    sitting.sawPrice ? "가격까지 봄" : null,
    ...sitting.clicks.map((click) => clickLabels[click]),
    sitting.device ? devices[sitting.device] : null,
    sitting.letter ? "우편 QR" : null,
    sitting.email ? "메일 링크" : null,
  ]
    .filter(Boolean)
    .join(" · ");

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
/** "2027-01-04" is already a New York date. */
const dueDay = (value: string) => value.slice(5).split("-").map(Number).join("/");

const potentialOrders: { value: PotentialOrder | "none"; label: string }[] = [
  { value: "none", label: "기본 순서" },
  { value: "high", label: "포텐셜 높은 순" },
  { value: "low", label: "포텐셜 낮은 순" },
];

type Mailing = "all" | "mailed" | "not_mailed";
const inMailing = (item: OutreachItem, mailing: Mailing) =>
  mailing === "all" || Boolean(item.mailed_on) === (mailing === "mailed");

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
  const [field, setField] = useState<OutreachField | "all">("all");
  const [mailing, setMailing] = useState<Mailing>("all");
  const [byField, setByField] = useState(false);
  const [order, setOrder] = useState<PotentialOrder | "none">("none");
  const [query, setQuery] = useState("");
  const today = new Date(now);
  const rows = items.map((item) => ({
    item,
    stage: getOutreachStage(item),
    field: getField(item.trade),
    task: getOutreachTask(item, today),
    rejected: isRejected(item),
  }));
  const words = query.trim().toLowerCase();
  const matched = rows.filter((row) =>
    [row.item.firm_name, row.item.contact_name, row.item.email, row.item.city, row.item.trade, row.item.memo, row.item.site_builder]
      .join(" ")
      .toLowerCase()
      .includes(words),
  );
  const found = matched.filter((row) => inMailing(row.item, mailing));
  const inStage = found.filter((row) => stage === "all" || row.stage === stage);
  const inField = found.filter((row) => field === "all" || row.field === field);
  const shown = inStage.filter((row) => field === "all" || row.field === field);
  const byClosing = (a: (typeof rows)[number], b: (typeof rows)[number]) =>
    (b.item.outcome_at ?? "").localeCompare(a.item.outcome_at ?? "");
  const byTask = [
    {
      label: "지금 할 일",
      rows: shown
        .filter((row) => row.task && !row.rejected)
        .sort((a, b) => Number(b.task?.urgent) - Number(a.task?.urgent)),
    },
    {
      label: "답을 기다리는 중",
      rows: shown
        .filter(
          (row) =>
            !row.task && !row.item.outcome && row.stage !== "making" && !isGift(row.item),
        )
        .sort(
          (a, b) =>
            b.item.reading.score - a.item.reading.score ||
            getLastActivity(b.item) - getLastActivity(a.item),
        ),
    },
    {
      label: "감사 선물",
      rows: shown.filter(
        (row) =>
          !row.task && !row.item.outcome && row.stage !== "making" && isGift(row.item),
      ),
    },
    {
      label: "제작 중",
      rows: shown.filter((row) => row.stage === "making"),
    },
    {
      label: "보류와 계약",
      rows: shown
        .filter((row) => !row.task && row.item.outcome && !row.rejected)
        .sort(byClosing),
    },
    {
      label: "거절됨 (Rejected)",
      rows: shown.filter((row) => row.rejected).sort(byClosing),
    },
  ];
  // Inside a field, firms keep the order they have in the list by task.
  const inOrder = byTask.flatMap((group) => group.rows);
  const groups = (
    byField
      ? FIELDS.map((label) => ({
          label,
          rows: inOrder.filter((row) => row.field === label),
        }))
      : byTask
  )
    .filter((group) => group.rows.length > 0)
    .map(({ label, rows }) => ({
      label,
      rows:
        order === "none"
          ? rows
          : rows.toSorted((a, b) => byPotential(order)(a.item, b.item)),
    }));
  // Each row of buttons counts what a click on it would show.
  const stageFilters = [
    { value: "all" as const, label: "전체", count: inField.length },
    ...stages.map(({ value, label }) => ({
      value,
      label,
      count: inField.filter((row) => row.stage === value).length,
    })),
  ].filter(({ value }) => value === "all" || value === stage || rows.some((row) => row.stage === value));
  const fieldFilters = [
    { value: "all" as const, label: "전체", count: inStage.length },
    ...FIELDS.map((value) => ({
      value,
      label: value,
      count: inStage.filter((row) => row.field === value).length,
    })),
  ].filter(({ value }) => value === "all" || value === field || rows.some((row) => row.field === value));

  const mailingFilters = (
    [
      ["all", "전체"],
      ["mailed", "보냄"],
      ["not_mailed", "안 보냄"],
    ] as const
  ).map(([value, label]) => ({
    value,
    label,
    count: matched.filter(
      (row) =>
        inMailing(row.item, value) &&
        (stage === "all" || row.stage === stage) &&
        (field === "all" || row.field === field),
    ).length,
  }));

  return (
    <section className="break-keep">
      <ReadingSummary items={items.filter((item) => !isGift(item))} />
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <FilterRow label="업종" options={fieldFilters} value={field} onChange={setField} />
          <FilterRow label="단계" options={stageFilters} value={stage} onChange={setStage} />
          <FilterRow label="우편" options={mailingFilters} value={mailing} onChange={setMailing} />
          <FilterRow
            label="묶기"
            options={[
              { value: "task" as const, label: "할 일별" },
              { value: "field" as const, label: "업종별" },
            ]}
            value={byField ? "field" : "task"}
            onChange={(value) => setByField(value === "field")}
          />
          {/* Wide screens sort from the table heading instead. */}
          <div className="xl:hidden">
            <FilterRow label="정렬" options={potentialOrders} value={order} onChange={setOrder} />
          </div>
        </div>
        <label className="relative block md:w-64">
          <span className="sr-only">업체 찾기</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
          <input
            className="ui-input pl-9!"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="업체, 이메일, 지역, Wix"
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
                <div className="hidden grid-cols-[minmax(0,1fr)_4.5rem_6rem_5rem_7rem_12rem_2rem] gap-4 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-xs font-bold text-[var(--muted)] xl:grid">
                  <span>업체</span>
                  <PotentialHeading order={order} onChange={setOrder} />
                  <span>단계</span>
                  <span>보낸 날</span>
                  <span>열람</span>
                  <span>다음 할 일</span>
                </div>
                {group.rows.map((row) => (
                  <OutreachRow key={row.item.id} {...row} today={newYorkDate(today)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function FilterRow<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: Value; label: string; count?: number }[];
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <div className="flex items-start gap-3" role="group" aria-label={label}>
      <span className="w-8 shrink-0 pt-2.5 text-sm text-[var(--muted)]" aria-hidden="true">
        {label}
      </span>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`inline-flex min-h-10 items-center gap-2 border px-3 text-sm! font-semibold! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)] ${
              value === option.value
                ? "border-[var(--coral)] bg-[var(--coral-quiet)] text-[var(--coral-strong)]"
                : "border-[var(--border)] bg-white text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {option.label}
            {option.count === undefined ? null : (
              <span className="tabular-nums">{option.count}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

function OutreachRow({
  item,
  stage,
  task,
  rejected,
  today,
}: {
  item: OutreachItem;
  stage: OutreachStage;
  task: ReturnType<typeof getOutreachTask>;
  rejected: boolean;
  today: string;
}) {
  const badge = stages.find((option) => option.value === stage)!;
  const followUp = getFollowUp(item);
  const gift = isGift(item);
  const { reading } = item;
  // Their own words, so a wrong filing is easy to spot. A later "thanks" is not the refusal.
  const refusal = rejected
    ? item.events
        .filter((event) => event.kind === "reply" && event.snippet)
        .sort(
          (a, b) =>
            Number(looksDeclined(b.snippet!)) - Number(looksDeclined(a.snippet!)) ||
            b.occurred_at.localeCompare(a.occurred_at),
        )[0]?.snippet
    : null;
  // "잠깐 봄" is a claim about time, so it needs a measured time.
  const interest =
    reading.interest && (reading.interest !== "low" || reading.seconds !== null)
      ? interests[reading.interest]
      : null;
  const views =
    reading.count > 0
      ? [
          `${reading.count}번`,
          reading.seconds === null ? null : formatSeconds(reading.seconds),
        ]
          .filter(Boolean)
          .join(" · ")
      : null;
  const records = [
    ...item.events.map((event) => ({
      id: event.id,
      at: event.occurred_at,
      label: eventLabels[event.kind],
      snippet: event.snippet,
    })),
    ...reading.sittings.slice(0, 20).map((sitting) => ({
      id: sitting.id,
      at: sitting.at,
      label: sitting.automatic ? "자동 검사로 보이는 열람" : "제안 열어봄",
      snippet: describeSitting(sitting),
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return (
    <details className="group border-b border-[var(--border)] last:border-b-0">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-2 px-5 py-4 hover:bg-[#FAF9F8] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--coral)] xl:grid-cols-[minmax(0,1fr)_4.5rem_6rem_5rem_7rem_12rem_2rem] [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-semibold">{item.firm_name}</span>
          <span className="block text-sm text-[var(--muted)]">
            {[item.trade, item.city].filter(Boolean).join(", ")}
            {item.site_builder && item.site_builder !== "unknown" ? (
              <span className="whitespace-nowrap">
                {" · "}
                <span className="font-medium text-[var(--foreground)]">{item.site_builder} 사이트</span>
              </span>
            ) : null}
          </span>
          {item.mailed_on ? (
            <span className="mt-1 block text-xs font-semibold tabular-nums text-[var(--info)]">
              우편 {dueDay(item.mailed_on)} 보냄
            </span>
          ) : null}
          {item.block ? (
            <span className="mt-1 block text-xs font-semibold text-[#8A1F1F]">
              연락 차단됨
            </span>
          ) : null}
          {refusal ? (
            <span className="mt-1 line-clamp-2 block break-words text-sm">
              “{refusal}”
            </span>
          ) : null}
        </span>
        <PotentialPicker item={item} />
        <span className="col-span-2 col-start-2 row-start-1 justify-self-end xl:col-span-1 xl:col-start-auto xl:row-start-auto xl:justify-self-start">
          <span className={`inline-flex h-6 items-center whitespace-nowrap border px-2 text-xs font-semibold ${badge.tone}`}>
            {badge.label}
          </span>
        </span>
        <span className={`col-start-1 row-start-2 text-sm tabular-nums xl:col-start-auto xl:row-start-auto ${item.last_sent_at ? "" : "hidden xl:block"}`}>
          <span className="text-[var(--muted)] xl:hidden">보냄 </span>
          {day(item.last_sent_at)}
          {item.sent_count > 1 ? ` (${item.sent_count}통)` : ""}
        </span>
        <span className={`col-span-2 col-start-2 row-start-2 text-right text-sm tabular-nums xl:col-span-1 xl:col-start-auto xl:row-start-auto xl:text-left ${views ? "" : "hidden xl:block"}`}>
          <span className="text-[var(--muted)] xl:hidden">열람 </span>
          {views ?? "-"}
          {interest ? (
            <span className={`block text-xs font-semibold ${interest.tone}`}>
              {interest.label}
            </span>
          ) : null}
        </span>
        <span className={`col-start-1 row-start-3 text-sm xl:col-start-auto xl:row-start-auto ${task?.urgent ? "font-semibold text-[var(--coral-strong)]" : task ? "" : "text-[var(--muted)]"}`}>
          {task?.label ?? (item.block ? "연락하지 않기" : followUp ? `${dueDay(followUp.due)} 2차 메일 (${FOLLOW_UP_LABELS[followUp.kind]})` : stage === "making" ? "제안서 올라가면 보내기" : item.outcome ? "-" : gift ? (reading.count > 0 ? "열어봤습니다" : "아직 안 열어봄") : "답 기다리기")}
        </span>
        <ChevronDown className="col-start-3 row-start-3 h-4 w-4 justify-self-end xl:col-start-auto xl:row-start-auto text-[var(--muted)] transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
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
              <Outside href={`http://${item.website}`} label={`지금 사이트 ${item.website}`}>
                {item.website}
              </Outside>
              <span className="mt-1 block text-[var(--muted)]">
                {item.site_builder === "unknown"
                  ? "제작 도구 표시 없음"
                  : item.site_builder
                    ? `${item.site_builder}로 만든 사이트`
                    : "제작 도구 확인 안 됨"}
              </span>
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
          {stage === "ready" && !gift ? (
            <Link
              href={`/outreach/${item.id}/email`}
              prefetch={false}
              className="ui-button ui-button-secondary mt-3 gap-2 font-semibold!"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              1차 메일 미리보기
            </Link>
          ) : null}
          {followUp ? (
            <Link
              href={`/outreach/${item.id}/second-email`}
              prefetch={false}
              className="ui-button ui-button-secondary mt-3 gap-2 font-semibold!"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              2차 메일 미리보기
            </Link>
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
              <ul
                className={`grid gap-3 ${getPageDesigns(item).length === 2 ? "grid-cols-2" : "grid-cols-3"}`}
              >
                {getPageDesigns(item).map((design) => (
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
                        <DesignView reading={reading} design={design} />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {reading.count > 0 ? (
            <section>
              <PanelTitle>열람 분석</PanelTitle>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
                <Fact label="관심도">{interest?.label ?? "측정 전"}</Fact>
                <Fact label="본 시간">
                  {reading.seconds === null ? "측정 전" : formatSeconds(reading.seconds)}
                </Fact>
                <Fact label="방문">
                  {reading.count}번{reading.days > 1 ? `, ${reading.days}일` : ""}
                </Fact>
                <Fact label="제안서 읽은 깊이">
                  {reading.proposalScroll === null ? "측정 전" : `${reading.proposalScroll}%`}
                </Fact>
                {gift ? null : (
                  <Fact label="가격 부분">
                    {reading.sawPrice ? "봄" : reading.proposalScroll === null ? "측정 전" : "못 봄"}
                  </Fact>
                )}
                <Fact label="기기">
                  {reading.browsers > 0 ? `${reading.browsers}대` : "측정 전"}
                </Fact>
              </dl>
              {reading.clicks.length > 0 ? (
                <p className="mt-4 font-medium text-[var(--coral-strong)]">
                  {reading.clicks.map((click) => clickLabels[click]).join(", ")}
                </p>
              ) : null}
            </section>
          ) : null}

          <section>
            <PanelTitle>기록</PanelTitle>
            <ol className="space-y-2.5">
              {records.map((record) => (
                <Record key={record.id} at={record.at} snippet={record.snippet}>
                  {record.label}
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
          <MailingForm key={item.mailed_on} item={item} today={today} rejected={rejected} />
          <BlockForm item={item} />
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

/** Each click moves on: highest first, lowest first, then the list's own order. */
function PotentialHeading({
  order,
  onChange,
}: {
  order: PotentialOrder | "none";
  onChange: (order: PotentialOrder | "none") => void;
}) {
  const step = potentialOrders.findIndex(({ value }) => value === order);
  const next = potentialOrders[(step + 1) % potentialOrders.length];
  const Icon = order === "high" ? ArrowDown : order === "low" ? ArrowUp : ChevronsUpDown;
  return (
    <button
      type="button"
      title={`누르면 ${next.label}`}
      aria-label={`포텐셜, 지금 ${potentialOrders[step].label}. 누르면 ${next.label}`}
      onClick={() => onChange(next.value)}
      className={`-my-3 inline-flex items-center gap-1 justify-self-start py-3 hover:text-[var(--coral-strong)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--coral)] ${
        order === "none" ? "" : "text-[var(--coral-strong)]"
      }`}
    >
      포텐셜
      <Icon className="h-3 w-3" aria-hidden="true" />
    </button>
  );
}

/** The owner's own score, saved as soon as it is picked. Opening the row is not needed. */
function PotentialPicker({ item }: { item: OutreachItem }) {
  const [score, setScore] = useOptimistic(item.potential_score ?? null);
  const [saving, startSaving] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const save = (value: string) =>
    startSaving(async () => {
      setScore(value ? Number(value) : null);
      let failed: string | null;
      try {
        failed = (await updateOutreachPotentialAction(item.id, value)).error;
      } catch (reason) {
        unstable_rethrow(reason);
        failed = "저장하지 못했습니다. 다시 골라 주세요.";
      }
      startSaving(() => setError(failed));
    });

  return (
    <>
      <span className="col-start-2 row-start-3 flex items-center gap-2 justify-self-end xl:col-start-auto xl:row-start-auto xl:justify-self-start">
        <span className="text-sm text-[var(--muted)] xl:hidden" aria-hidden="true">
          포텐셜
        </span>
        <span
          aria-busy={saving}
          className={`relative inline-flex h-10 w-14 items-center justify-center gap-1 border tabular-nums hover:border-[var(--coral)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--coral)] ${
            score === null
              ? "border-dashed border-[var(--border-strong)] bg-white text-[var(--muted)]"
              : "border-[var(--coral)] bg-white text-[var(--coral-strong)]"
          }`}
        >
          <span className={score === null ? "" : "text-lg font-bold"} aria-hidden="true">
            {score ?? "-"}
          </span>
          <ChevronsUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
          {/* The phone's own list opens. 16px text keeps iPhones from zooming in. */}
          <select
            aria-label={`${item.firm_name} 포텐셜 점수`}
            value={score ?? ""}
            onChange={(event) => save(event.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer text-base! opacity-0"
          >
            <option value="">{score === null ? "점수 없음" : "점수 지우기"}</option>
            {Array.from({ length: 10 }, (_, index) => 10 - index).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </span>
      </span>
      {error ? (
        <span role="alert" className="order-last col-span-full text-sm text-[#8A1F1F]">
          {error}
        </span>
      ) : null}
    </>
  );
}

/** Staff post the printed proposal themselves, then tick it off here. */
function MailingForm({
  item,
  today,
  rejected,
}: {
  item: OutreachItem;
  today: string;
  rejected: boolean;
}) {
  const [mailed, setMailed] = useState(Boolean(item.mailed_on));
  return (
    <form action={updateOutreachMailingAction} className="mt-8 space-y-3 border-t border-[var(--border)] pt-6">
      <input type="hidden" name="proposal_id" value={item.id} />
      <label className="flex min-h-10 cursor-pointer items-center gap-3 font-medium">
        <input
          type="checkbox"
          name="mailed"
          checked={mailed}
          onChange={(event) => setMailed(event.target.checked)}
          className="h-5 w-5 accent-[var(--coral)]"
        />
        우편 보냄
      </label>
      {(rejected || item.block) && !item.mailed_on ? (
        <p className="text-[#8A1F1F]">
          {item.block ? "연락을 차단한" : "거절한"} 업체입니다. 우편을 보내지 마세요.
        </p>
      ) : null}
      {mailed ? (
        <label className="block space-y-1.5">
          <span className="block text-[var(--muted)]">보낸 날짜</span>
          <input
            type="date"
            name="mailed_on"
            required
            defaultValue={item.mailed_on ?? today}
            className="ui-input"
          />
        </label>
      ) : null}
      <button className="ui-button ui-button-secondary font-semibold!">우편 저장</button>
    </form>
  );
}

/** One list for mail, phone and post. */
function BlockForm({ item }: { item: OutreachItem }) {
  const { block } = item;
  return (
    <div className="mt-8 border-t border-[var(--border)] pt-6">
      {block ? (
        <form action={releaseOutreachBlockAction} className="space-y-3">
          <input type="hidden" name="block_id" value={block.id} />
          <p className="font-medium text-[#8A1F1F]">메일, 전화, 우편 모두 차단됨</p>
          <p className="break-words text-[var(--muted)]">
            {day(block.created_at)} {block.created_by}
            {block.reason ? `: ${block.reason}` : ""}
            {block.proposal_id === item.id ? "" : ` (같은 연락처의 ${block.firm_name})`}
          </p>
          <p className="text-[var(--muted)]">
            고객이 다시 연락해도 좋다고 한 경우에만 해제하세요.
          </p>
          <button className="ui-button ui-button-secondary font-semibold!">차단 해제</button>
        </form>
      ) : (
        <details>
          <summary className="flex min-h-10 cursor-pointer items-center font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)]">
            연락 차단하기
          </summary>
          <form action={blockOutreachAction} className="mt-2 space-y-3">
            <input type="hidden" name="proposal_id" value={item.id} />
            <p className="text-[var(--muted)]">
              메일, 전화, 우편을 모두 멈추고
              {item.outcome === "won" ? " 새 제안을 보내지 않습니다." : " 결과를 거절로 정리합니다."}
            </p>
            <label className="block space-y-1.5">
              <span className="block text-[var(--muted)]">이유</span>
              <input
                className="ui-input"
                name="reason"
                required
                maxLength={200}
                placeholder="예: 전화로 연락 중단 요청"
              />
            </label>
            <button className="ui-button ui-button-secondary font-semibold!">차단 저장</button>
          </form>
        </details>
      )}
    </div>
  );
}

/** Who to contact first, and what the proposals as a whole are telling us. */
function ReadingSummary({ items }: { items: OutreachItem[] }) {
  const summary = summarizeReadings(items);
  if (summary.total.sent === 0) return null;
  const first = items
    .filter(
      (item) =>
        !item.outcome &&
        !item.last_reply_at &&
        (item.reading.interest === "high" || item.reading.interest === "some"),
    )
    .sort((a, b) => b.reading.score - a.reading.score)
    .slice(0, 5);

  return (
    <section aria-label="열람 분석" className="ui-card mb-8 grid gap-x-10 gap-y-8 p-5 text-sm lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <PanelTitle>먼저 연락할 곳</PanelTitle>
        {first.length === 0 ? (
          <p className="text-[var(--muted)]">아직 시안까지 자세히 본 업체가 없습니다.</p>
        ) : (
          <ol className="space-y-3">
            {first.map((item) => (
              <li key={item.id}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{item.firm_name}</span>
                  <span className={`text-xs font-semibold ${interests[item.reading.interest!].tone}`}>
                    {interests[item.reading.interest!].label}
                  </span>
                </span>
                <span className="block text-[var(--muted)]">
                  {getReasons(item.reading).join(" · ")}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="min-w-0 space-y-6">
        <div>
          <PanelTitle>업종별 반응</PanelTitle>
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-xs text-[var(--muted)]">
                <th scope="col" className="pb-2 text-left font-semibold">업종</th>
                {["보냄", "열어봄", "시안 봄", "답장"].map((label) => (
                  <th key={label} scope="col" className="whitespace-nowrap pb-2 pl-3 text-right font-semibold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...(summary.fields.length > 1 ? summary.fields : []), summary.total].map((row) => (
                <tr key={row.label} className="border-t border-[var(--border)] [&:last-child>*]:font-semibold">
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal">{row.label}</th>
                  <td className="text-right">{row.sent}</td>
                  <td className="text-right">{row.opened}</td>
                  <td className="text-right">{row.design}</td>
                  <td className="text-right">{row.replied}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <PanelTitle>시안별 반응</PanelTitle>
          <dl className="grid grid-cols-3 gap-4">
            {summary.designs.map(({ design, firms, average }) => (
              <Fact key={design} label={`${design.toUpperCase()}안`}>
                {firms}곳{average === null ? "" : ` · 평균 ${formatSeconds(average)}`}
              </Fact>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

function DesignView({
  reading,
  design,
}: {
  reading: OutreachReading;
  design: string;
}) {
  const view = reading.designs.find((row) => row.design === design);
  if (!view) return null;
  return (
    <span className="text-xs tabular-nums text-[var(--info)]">
      {view.seconds === null ? "열어봄" : formatSeconds(view.seconds)}
      {view.paths > 1 ? `, ${view.paths}쪽` : ""}
    </span>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[var(--muted)]">{label}</dt>
      <dd className="mt-0.5 font-medium tabular-nums">{children}</dd>
    </div>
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
