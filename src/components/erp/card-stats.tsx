import Link from "next/link";

import { MetricCard } from "@/components/erp/metric-card";
import {
  CARD_PERIODS,
  type CardPeriod,
  type CardReport,
  type CardTableRow,
} from "@/lib/card-stats";

const number = new Intl.NumberFormat("ko-KR");
const percent = (value: number) => `${Math.round(value * 100)}%`;

/** "2026-12-26" is a date without a time, so it is read as one. */
const dayLabel = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  weekday: "short",
  timeZone: "UTC",
});

export function CardPeriodPicker({ period }: { period: CardPeriod }) {
  return (
    <nav className="flex flex-wrap gap-2" aria-label="기간">
      {CARD_PERIODS.map((days) => (
        <Link
          key={days}
          href={`/cards?days=${days}`}
          aria-current={days === period ? "page" : undefined}
          className={`inline-flex min-h-10 items-center border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--coral)] ${
            days === period
              ? "border-[var(--coral)] bg-[var(--coral-quiet)] text-[var(--coral-strong)]"
              : "border-[var(--border-strong)] bg-white hover:border-[var(--coral)]"
          }`}
        >
          {days}일
        </Link>
      ))}
    </nav>
  );
}

export function CardStats({ report }: { report: CardReport }) {
  const { totals, resend, arrivals, sources } = report;

  return (
    <div className="space-y-8 break-keep">
      <section
        aria-label="요약"
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
      >
        <MetricCard label="만든 카드" value={number.format(totals.made)} detail="받는 사람 한 명에 한 장" />
        <MetricCard label="보냄" value={number.format(totals.sent)} detail="보내기를 누른 횟수" />
        <MetricCard label="열림" value={number.format(totals.opened)} detail="받은 카드를 연 횟수" />
        <MetricCard
          label="끝까지 봄"
          value={number.format(totals.finished)}
          detail={
            totals.opened
              ? `연 횟수의 ${percent(totals.finished / totals.opened)}`
              : "아직 열린 카드가 없음"
          }
        />
        <div className="col-span-2 md:col-span-1 *:h-full">
          <MetricCard
            label="다시 보낸 비율"
            value={resend.rate === null ? "아직 이름" : percent(resend.rate)}
            detail={`받은 기기 ${number.format(resend.receivers)}대 중 ${number.format(resend.resent)}대`}
            tone="coral"
          />
        </div>
      </section>

      <section aria-labelledby="card-sources" className="ui-card p-5">
        <h2 id="card-sources" className="text-lg font-semibold">
          어디서 왔나{" "}
          <span className="tabular-nums text-[var(--muted)]">
            {number.format(arrivals)}대
          </span>
        </h2>
        <p className="mt-2 font-medium">{report.verdict}</p>
        <ul className="mt-5 space-y-4 text-sm">
          {sources.map((source) => (
            <li key={source.label}>
              <span className="flex items-baseline justify-between gap-4">
                <span>{source.label}</span>
                <span className="shrink-0 tabular-nums">
                  {number.format(source.count)}대{" "}
                  <span className="inline-block w-10 text-right text-[var(--muted)]">
                    {percent(source.share)}
                  </span>
                </span>
              </span>
              <span
                className="mt-1.5 block h-2 bg-[var(--surface-strong)]"
                aria-hidden="true"
              >
                <span
                  className="block h-full bg-[var(--coral)]"
                  style={{ width: `${source.share * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-5 max-w-3xl text-sm leading-6 text-[var(--muted)]">
          카드 만들기 화면에 처음 온 기기를 한 번씩만 셉니다. 같은 사람도
          브라우저가 다르면 두 번 세고, 누구인지는 알 수 없습니다. 어디서 왔는지와
          다시 보낸 비율은 2026년 12월 25일부터 셌습니다.
        </p>
      </section>

      <div className="grid items-start gap-8 xl:grid-cols-2">
        <CardTable
          title="카드 종류별"
          head="종류"
          rows={report.bySeason}
        />
        <CardTable
          title="날짜별"
          head="날짜 (뉴욕)"
          rows={report.byDay.map((row) => ({
            ...row,
            label: dayLabel.format(new Date(`${row.key}T00:00:00Z`)),
          }))}
        />
      </div>
    </div>
  );
}

function CardTable({
  title,
  head,
  rows,
}: {
  title: string;
  head: string;
  rows: CardTableRow[];
}) {
  return (
    <section className="min-w-0">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {rows.length ? (
        <div className="ui-card overflow-x-auto">
          <table className="ui-table whitespace-nowrap tabular-nums [&_td]:px-3 [&_th]:px-3 [&_tr:last-child_td]:border-b-0">
            <thead>
              <tr>
                <th scope="col">{head}</th>
                <th scope="col" className="text-right!">만듦</th>
                <th scope="col" className="text-right!">보냄</th>
                <th scope="col" className="text-right!">열림</th>
                <th scope="col" className="text-right!">끝까지</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="font-medium">{row.label}</td>
                  <td className="text-right">{number.format(row.made)}</td>
                  <td className="text-right">{number.format(row.sent)}</td>
                  <td className="text-right">{number.format(row.opened)}</td>
                  <td className="text-right">{number.format(row.finished)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ui-card p-6 text-sm text-[var(--muted)]">
          이 기간에는 기록이 없습니다.
        </p>
      )}
    </section>
  );
}
