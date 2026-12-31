import type { SupabaseClient } from "@supabase/supabase-js";

import {
  EMPTY_OUTREACH_STATS,
  findBlock,
  type OutreachApprovalRow,
  type OutreachBlockRow,
  type OutreachEventRow,
  type OutreachItem,
  type OutreachProposalRow,
  type OutreachStats,
} from "@/lib/outreach";
import { isGift } from "@/lib/outreach-gifts";
import { readVisits, toViewStats, type OutreachVisitRow } from "@/lib/outreach-visits";

/** Every proposal with its mail and visits, read the same way by the list and the mail. */
export async function readOutreachItems(supabase: SupabaseClient) {
  const [proposals, stats, blocks] = await Promise.all([
    supabase
      .from("outreach_proposals")
      .select(
        "*, outreach_events(id, kind, occurred_at, page, snippet), outreach_visits(id, page, path, started_at, last_seen_at, active_seconds, scroll_pct, saw_price, clicks, device, via, browser), outreach_approvals(id, kind, decision, note, to_email, decided_by, decided_at, scheduled_for)",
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
    supabase.from("outreach_blocks").select("*").is("released_at", null),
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
    outreach_approvals: OutreachApprovalRow[];
  })[];

  return {
    error: proposals.error ?? stats.error ?? blocks.error,
    items: rows.map(({ outreach_events, outreach_visits, outreach_approvals, ...row }): OutreachItem => {
      const own = { ...EMPTY_OUTREACH_STATS, ...statsById.get(row.id) };
      const reading = readVisits(
        outreach_visits,
        [
          // No email starts the count for a gift, so its registration does.
          isGift(row) ? row.created_at : null,
          own.first_sent_at,
          own.last_sent_at,
          ...outreach_events
            .filter((event) => event.kind === "sent")
            .map((event) => event.occurred_at),
        ].filter((at) => at !== null),
      );
      return {
        ...own,
        ...toViewStats(reading),
        ...row,
        events: outreach_events,
        reading,
        approvals: outreach_approvals ?? [],
        block: findBlock(row, (blocks.data ?? []) as OutreachBlockRow[]),
      };
    }),
  };
}
