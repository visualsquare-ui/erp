/** Numbers of the greeting card site (card.visualsquare.com). It counts events by name only, so no person can be told from them. */
const CARD_SITE = "https://card.visualsquare.com";

export const CARD_PERIODS = [7, 14, 30, 60] as const;
export type CardPeriod = (typeof CARD_PERIODS)[number];

const MAX_DAYS = 60;
/** Below these the shares move too much to be read. */
const ENOUGH_ARRIVALS = 30;
const ENOUGH_RECEIVERS = 100;

const SOURCES = [
  { event: "from_card", label: "카드를 받아 본 기기" },
  { event: "from_kakao", label: "카카오톡" },
  { event: "from_search", label: "검색 (구글, 네이버 등)" },
  { event: "from_social", label: "SNS (인스타그램 등)" },
  { event: "from_else", label: "알 수 없음 (직접 입력, 문자 등)" },
] as const;

const SEASONS: Record<string, string> = {
  christmas: "크리스마스",
  newyear: "새해",
  birthday: "생일",
  graduation: "졸업",
  pass: "합격",
  promotion: "승진",
  anniversary: "결혼기념일",
  thankyou: "감사",
  lunar: "설날",
};

export type CardSumRow = { day: string; season: string; counts: number[] };
export type CardSums = { events: string[]; rows: CardSumRow[] };

export type CardFunnel = {
  made: number;
  sent: number;
  opened: number;
  finished: number;
};
export type CardTableRow = CardFunnel & { key: string; label: string };

export type CardReport = {
  totals: CardFunnel;
  resend: { receivers: number; resent: number; rate: number | null };
  arrivals: number;
  sources: { label: string; count: number; share: number }[];
  verdict: string;
  byDay: CardTableRow[];
  bySeason: CardTableRow[];
};

export function readCardPeriod(value: string | string[] | undefined): CardPeriod {
  return CARD_PERIODS.find((days) => String(days) === value) ?? 14;
}

/** Checks what the card site said, so that a change there shows a message here and not wrong numbers. */
export function parseCardSums(body: unknown): CardSums {
  const { events, rows } = (body ?? {}) as { events?: unknown; rows?: unknown };
  if (
    !Array.isArray(events) ||
    !events.every((event) => typeof event === "string") ||
    !Array.isArray(rows)
  )
    throw new Error("Unexpected card sums.");

  return {
    events,
    rows: rows.map((row: unknown) => {
      if (!Array.isArray(row)) throw new Error("Unexpected card sums row.");
      const [day, season, ...counts] = row as unknown[];
      if (
        typeof day !== "string" ||
        typeof season !== "string" ||
        counts.length !== events.length ||
        !counts.every((count) => Number.isFinite(count))
      )
        throw new Error("Unexpected card sums row.");
      return { day, season, counts: counts as number[] };
    }),
  };
}

/** The date in New York, which is how the card site names its days. */
export function newYorkDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
  }).format(now);
}

function firstDay(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (days - 1));
  return date.toISOString().slice(0, 10);
}

export function buildCardReport(
  sums: CardSums,
  days: number,
  now: Date,
): CardReport {
  const from = firstDay(newYorkDay(now), days);
  const rows = sums.rows.filter((row) => row.day >= from);
  const add = (event: string, list: CardSumRow[]) => {
    const index = sums.events.indexOf(event);
    return index < 0
      ? 0
      : list.reduce((total, row) => total + row.counts[index], 0);
  };
  const funnel = (list: CardSumRow[]): CardFunnel => ({
    made: add("make", list),
    sent: add("send", list),
    opened: add("open", list),
    finished: add("end", list),
  });
  const table = (keyOf: (row: CardSumRow) => string) =>
    [...new Set(rows.map(keyOf))]
      .map((key) => ({
        key,
        label: key,
        ...funnel(rows.filter((row) => keyOf(row) === key)),
      }))
      .filter((row) => row.made || row.sent || row.opened || row.finished);

  const counted = SOURCES.map(({ event, label }) => ({
    event,
    label,
    count: add(event, rows),
  }));
  const arrivals = counted.reduce((total, { count }) => total + count, 0);
  const shareOf = (...events: string[]) =>
    arrivals
      ? counted
          .filter(({ event }) => events.includes(event))
          .reduce((total, { count }) => total + count, 0) / arrivals
      : 0;

  const receivers = add("got", rows);
  const resent = add("back", rows);

  return {
    totals: funnel(rows),
    resend: {
      receivers,
      resent,
      rate: receivers >= ENOUGH_RECEIVERS ? resent / receivers : null,
    },
    arrivals,
    sources: counted.map(({ event, label, count }) => ({
      label,
      count,
      share: shareOf(event),
    })),
    verdict: toVerdict(
      arrivals,
      shareOf("from_search", "from_social"),
      shareOf("from_card", "from_kakao"),
    ),
    byDay: table((row) => row.day).sort((a, b) => b.key.localeCompare(a.key)),
    bySeason: table((row) => row.season)
      .map((row) => ({ ...row, label: SEASONS[row.key] ?? row.key }))
      .sort((a, b) => b.made + b.opened - (a.made + a.opened)),
  };
}

function toVerdict(arrivals: number, strangers: number, friends: number) {
  if (arrivals < ENOUGH_ARRIVALS)
    return `아직 판단하기 이릅니다. 처음 온 기기가 ${ENOUGH_ARRIVALS}대를 넘으면 여기에 정리됩니다.`;
  if (strangers >= 0.2)
    return "검색이나 SNS로 찾아온, 모르는 사람도 쓰고 있습니다.";
  if (friends >= 0.5)
    return "대부분 카드를 받은 사람과 카카오톡을 통해, 아는 사이로 퍼지고 있습니다.";
  return "어디서 왔는지 알 수 없는 기기가 많아 단정하기 어렵습니다.";
}

/** Null when the card site cannot be read. The page then says so, and the rest of the ERP goes on. */
export async function getCardSums(): Promise<CardSums | null> {
  const key = process.env.CARD_STATS_KEY;
  if (!key) {
    console.error("Card stats: CARD_STATS_KEY is not configured.");
    return null;
  }

  try {
    const response = await fetch(
      `${process.env.CARD_STATS_URL ?? CARD_SITE}/api/count/sums?days=${MAX_DAYS}`,
      {
        headers: { authorization: `Bearer ${key}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
    return parseCardSums(await response.json());
  } catch (error) {
    console.error("Card stats failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return null;
  }
}
