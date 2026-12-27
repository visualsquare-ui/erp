import type { OutreachItem, OutreachStats } from "@/lib/outreach";

export type OutreachPage = "proposal" | "a" | "b" | "c";
export type OutreachClick = "call" | "email" | "decline" | "seo";
export type OutreachDevice = "phone" | "tablet" | "computer";

export type OutreachVisitRow = {
  id: string;
  page: OutreachPage;
  path: string;
  started_at: string;
  last_seen_at: string;
  /** Null: recorded before details were measured (until 2026-12-24). */
  active_seconds: number | null;
  scroll_pct: number | null;
  saw_price: boolean;
  clicks: string[];
  device: OutreachDevice | null;
  via: "letter" | "email" | null;
  browser: string | null;
};

const PAGES = ["proposal", "a", "b", "c"] as const;
const DESIGNS = ["a", "b", "c"] as const;
const CLICKS = ["call", "email", "decline", "seo"];
const DEVICES = ["phone", "tablet", "computer"];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Checks a report from a proposal page and shapes it for record_outreach_visit. */
export function parseVisitReport(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const pick = (key: string, allowed: readonly string[]) =>
    allowed.includes(v[key] as string) ? (v[key] as string) : null;
  const count = (key: string, max: number) =>
    typeof v[key] === "number" && Number.isFinite(v[key])
      ? Math.min(max, Math.max(0, Math.round(v[key] as number)))
      : null;
  const uuid = (key: string) =>
    typeof v[key] === "string" && UUID.test(v[key] as string)
      ? (v[key] as string)
      : null;
  const page = pick("page", PAGES);

  if (typeof v.slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(v.slug) || !page)
    return null;

  return {
    // Pages cached from before this change send no id and no details.
    p_id: uuid("id") ?? crypto.randomUUID(),
    p_slug: v.slug,
    p_page: page,
    p_path:
      typeof v.path === "string" && /^[\w./-]{0,120}$/.test(v.path) ? v.path : "",
    p_active_seconds: count("seconds", 86_400),
    p_scroll_pct: count("scroll", 100),
    p_saw_price: v.price === true,
    p_clicks: Array.isArray(v.clicks)
      ? CLICKS.filter((click) => (v.clicks as unknown[]).includes(click))
      : [],
    p_device: pick("device", DEVICES),
    p_via: pick("via", ["letter", "email"]),
    p_browser: uuid("browser"),
  };
}

export type OutreachSitting = {
  id: string;
  at: string;
  seconds: number | null;
  pages: {
    page: OutreachPage;
    seconds: number | null;
    /** Pages opened inside the design, its first page included. */
    paths: number;
    scroll: number | null;
  }[];
  sawPrice: boolean;
  clicks: OutreachClick[];
  device: OutreachDevice | null;
  letter: boolean;
  email: boolean;
  browser: string | null;
  /** Opened right after our mail and left at once: most likely a mail scanner. */
  automatic: boolean;
};

const MINUTE = 60 * 1000;
export const SITTING_GAP = 30 * MINUTE;
export const SCAN_WINDOW = 2 * MINUTE;
export const SCAN_SECONDS = 20;

const time = (value: string) => new Date(value).getTime();
/** Null only when nothing was measured, so old visits do not read as 0 seconds. */
const sum = (values: (number | null)[]) =>
  values.reduce<number | null>(
    (total, value) => (value === null ? total : (total ?? 0) + value),
    null,
  );
const highest = (values: (number | null)[]) =>
  values.reduce<number | null>(
    (top, value) => (value === null ? top : Math.max(top ?? 0, value)),
    null,
  );

/** One sitting: the same browser, with no break longer than half an hour. */
export function getSittings(
  visits: OutreachVisitRow[],
  sentAt: string[],
): OutreachSitting[] {
  if (sentAt.length === 0) return [];
  const sent = sentAt.map(time);
  const firstSent = Math.min(...sent);
  const groups: OutreachVisitRow[][] = [];
  const open = new Map<string, { rows: OutreachVisitRow[]; end: number }>();

  // Visits before the first email are our own previews.
  for (const visit of visits
    .filter((row) => time(row.started_at) >= firstSent)
    .sort((a, b) => time(a.started_at) - time(b.started_at))) {
    const key = visit.browser ?? "";
    const last = open.get(key);
    const end = Math.max(time(visit.last_seen_at), time(visit.started_at));
    if (last && time(visit.started_at) - last.end <= SITTING_GAP) {
      last.rows.push(visit);
      last.end = Math.max(last.end, end);
    } else {
      const rows = [visit];
      groups.push(rows);
      open.set(key, { rows, end });
    }
  }

  return groups
    .map((rows): OutreachSitting => {
      const start = time(rows[0].started_at);
      const seconds = sum(rows.map((row) => row.active_seconds));
      return {
        id: rows[0].id,
        at: rows[0].started_at,
        seconds,
        pages: PAGES.flatMap((page) => {
          const own = rows.filter((row) => row.page === page);
          return own.length === 0
            ? []
            : [
                {
                  page,
                  seconds: sum(own.map((row) => row.active_seconds)),
                  paths: new Set(own.map((row) => row.path)).size,
                  scroll: highest(own.map((row) => row.scroll_pct)),
                },
              ];
        }),
        sawPrice: rows.some((row) => row.saw_price),
        clicks: CLICKS.filter((click) =>
          rows.some((row) => row.clicks.includes(click)),
        ) as OutreachClick[],
        device: rows.find((row) => row.device)?.device ?? null,
        letter: rows.some((row) => row.via === "letter"),
        email: rows.some((row) => row.via === "email"),
        browser: rows[0].browser,
        automatic:
          (seconds ?? 0) < SCAN_SECONDS &&
          sent.some((at) => start >= at && start - at <= SCAN_WINDOW),
      };
    })
    .reverse();
}

export type OutreachInterest = "high" | "some" | "low";

export type OutreachReading = {
  sittings: OutreachSitting[];
  /** Sittings that look like a person, not a mail scanner. */
  count: number;
  automatic: number;
  seconds: number | null;
  proposalScroll: number | null;
  sawPrice: boolean;
  designs: { design: "a" | "b" | "c"; seconds: number | null; paths: number }[];
  clicks: OutreachClick[];
  browsers: number;
  days: number;
  interest: OutreachInterest | null;
  /** Orders firms: a higher number means we should call them sooner. */
  score: number;
};

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

export function readVisits(
  visits: OutreachVisitRow[],
  sentAt: string[],
): OutreachReading {
  const sittings = getSittings(visits, sentAt);
  const people = sittings.filter((sitting) => !sitting.automatic);
  const pages = people.flatMap((sitting) => sitting.pages);
  const seconds = sum(people.map((sitting) => sitting.seconds));
  const clicks = CLICKS.filter((click) =>
    people.some((sitting) => sitting.clicks.includes(click as OutreachClick)),
  ) as OutreachClick[];
  const designs = DESIGNS.flatMap((design) => {
    const own = pages.filter((page) => page.page === design);
    return own.length === 0
      ? []
      : [
          {
            design,
            seconds: sum(own.map((page) => page.seconds)),
            paths: highest(own.map((page) => page.paths)) ?? 1,
          },
        ];
  });
  const days = new Set(people.map((sitting) => dayKey.format(new Date(sitting.at))))
    .size;
  const browsers = new Set(people.flatMap((sitting) => sitting.browser ?? [])).size;
  const sawPrice = people.some((sitting) => sitting.sawPrice);
  const contacted = clicks.includes("call") || clicks.includes("email");
  const read = seconds ?? 0;

  const interest: OutreachInterest | null =
    people.length === 0
      ? null
      : clicks.includes("decline")
        ? "low"
        : contacted ||
            (designs.length > 0 && (days > 1 || browsers > 1 || read >= 180))
          ? "high"
          : designs.length > 0 || people.length > 1 || sawPrice || read >= 60
            ? "some"
            : "low";
  const rank = { high: 3, some: 2, low: 1 };

  return {
    sittings,
    count: people.length,
    automatic: sittings.length - people.length,
    seconds,
    proposalScroll: highest(
      pages.filter((page) => page.page === "proposal").map((page) => page.scroll),
    ),
    sawPrice,
    designs,
    clicks,
    browsers,
    days,
    interest,
    score: interest
      ? rank[interest] * 100_000 +
        (contacted ? 50_000 : 0) +
        Math.min(read, 3_600) +
        designs.length * 60 +
        (days - 1) * 300
      : 0,
  };
}

/** Active seconds on our pages that count as having looked at the designs. */
export const LOOK_SECONDS = 10;

/**
 * When this firm first really looked at the designs. A click alone does not count,
 * since mail scanners follow links too: it takes a design page, ten seconds of
 * reading, a second visit or a contact button.
 */
export function getFirstLook(reading: Pick<OutreachReading, "sittings">): string | null {
  let seconds = 0;
  let visits = 0;
  for (const sitting of [...reading.sittings].reverse()) {
    if (sitting.automatic) continue;
    seconds += sitting.seconds ?? 0;
    // Visits before 2026-12-24 were not measured, so only a design counts there.
    if (sitting.seconds !== null) visits += 1;
    if (
      sitting.pages.some((page) => page.page !== "proposal") ||
      seconds >= LOOK_SECONDS ||
      visits > 1 ||
      sitting.clicks.some((click) => click === "call" || click === "email")
    )
      return sitting.at;
  }
  return null;
}

/** The view fields of the stage logic, without visits made by mail scanners. */
export const toViewStats = (
  reading: OutreachReading,
): Pick<OutreachStats, "last_view_at" | "view_count" | "viewed_designs"> => ({
  last_view_at: reading.sittings.find((sitting) => !sitting.automatic)?.at ?? null,
  view_count: reading.count,
  viewed_designs: reading.designs.map(({ design }) => design),
});

export type OutreachSummaryRow = {
  label: string;
  sent: number;
  opened: number;
  design: number;
  replied: number;
};

/** Every field, in the order the list shows them. */
export const FIELDS = ["법률", "회계·세무", "의료", "건축·주방", "업종 없음"] as const;
export type OutreachField = (typeof FIELDS)[number];

/** Trades are written freely, almost one per firm, so firms are compared by field. */
export function getField(trade: string | null): OutreachField {
  if (!trade) return "업종 없음";
  if (/진료|수의|소아과|치과|피부과|카이로|내과|병원|의원/.test(trade)) return "의료";
  if (/건축|가구|주방|목공|구조 엔지니어/.test(trade)) return "건축·주방";
  if (/회계|CPA|세금|기장|부키핑|^세무\(|^세무·사업 서비스/.test(trade)) return "회계·세무";
  return "법률";
}

type SummaryItem = Pick<
  OutreachItem,
  "trade" | "first_sent_at" | "last_reply_at" | "reading"
>;

export function summarizeReadings(items: SummaryItem[]) {
  const sent = items.filter((item) => item.first_sent_at);
  const row = (label: string, rows: SummaryItem[]): OutreachSummaryRow => ({
    label,
    sent: rows.length,
    opened: rows.filter((item) => item.reading.count > 0).length,
    design: rows.filter((item) => item.reading.designs.length > 0).length,
    replied: rows.filter((item) => item.last_reply_at).length,
  });
  const fields = [...new Set(sent.map((item) => getField(item.trade)))];

  return {
    total: row("전체", sent),
    fields: fields
      .map((field) =>
        row(field, sent.filter((item) => getField(item.trade) === field)),
      )
      .sort((a, b) => b.sent - a.sent),
    designs: DESIGNS.map((design) => {
      const opened = sent.flatMap((item) =>
        item.reading.designs.filter((view) => view.design === design),
      );
      const measured = opened.flatMap((view) => view.seconds ?? []);
      return {
        design,
        firms: opened.length,
        average: measured.length
          ? Math.round(measured.reduce((a, b) => a + b, 0) / measured.length)
          : null,
      };
    }),
  };
}

export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}초`;
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`;
  return seconds % 60 ? `${minutes}분 ${seconds % 60}초` : `${minutes}분`;
}
