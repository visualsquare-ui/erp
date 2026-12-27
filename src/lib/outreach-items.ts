import type { SupabaseClient } from "@supabase/supabase-js";

import {
  EMPTY_OUTREACH_STATS,
  type OutreachEventRow,
  type OutreachItem,
  type OutreachProposalRow,
  type OutreachStats,
} from "@/lib/outreach";
import { readVisits, toViewStats, type OutreachVisitRow } from "@/lib/outreach-visits";

/** Every proposal with its mail and visits, read the same way by the list and the mail. */
export async function readOutreachItems(supabase: SupabaseClient) {
  const [proposals, stats] = await Promise.all([
    supabase
      .from("outreach_proposals")
      .select(
        "*, outreach_events(id, kind, occurred_at, page, snippet), outreach_visits(id, page, path, started_at, last_seen_at, active_seconds, scroll_pct, saw_price, clicks, device, via, browser)",
      )
      // Visits come from outreach_visits. The old view events are copies of them.
      .neq("outreach_events.kind", "view")
      .order("created_at", { ascending: false })
      .order("occurred_at", {
        ascending: false,
        referencedTable: "outreach_events",
      })
      .limit(12, { referencedTable: "outreach_events" })
      .order("started_at", {
        ascending: false,
        referencedTable: "outreach_visits",
      })
      .limit(300, { referencedTable: "outreach_visits" }),
    supabase.from("outreach_proposal_stats").select("*"),
  ]);
  const statsById = new Map(
    ((stats.data ?? []) as (OutreachStats & { proposal_id: string })[]).map((row) => [
      row.proposal_id,
      row,
    ]),
  );
  const rows = (proposals.data ?? []) as (OutreachProposalRow & {
    outreach_events: OutreachEventRow[];
    outreach_visits: OutreachVisitRow[];
  })[];

  return {
    error: proposals.error ?? stats.error,
    items: rows.map(({ outreach_events, outreach_visits, ...row }): OutreachItem => {
      const own = { ...EMPTY_OUTREACH_STATS, ...statsById.get(row.id) };
      const reading = readVisits(
        outreach_visits,
        [
          own.first_sent_at,
          own.last_sent_at,
          ...outreach_events
            .filter((event) => event.kind === "sent")
            .map((event) => event.occurred_at),
        ].filter((at) => at !== null),
      );
      return { ...own, ...toViewStats(reading), ...row, events: outreach_events, reading };
    }),
  };
}
