"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  buildInvoiceSyncUpdate,
  buildVendorBillSyncUpdate,
} from "@/lib/accounting";
import {
  calculateInvoiceDraft,
  normalizeDiscountType,
  isExtraRevision,
  roundMoney,
  toNumber,
} from "@/lib/erp-calculations";
import {
  buildGeneratedPurchaseOrderNumber,
  buildGeneratedVendorBillNumber,
  getDateNumberToken,
  getVendorCode,
} from "@/lib/document-numbering";
import {
  buildNextEstimateNumber,
  getDefaultEstimateValidUntil,
  normalizeLineBreaks,
} from "@/lib/estimate-document";
import { addPaymentTermDays, type PaymentTerms } from "@/lib/format";
import { optionalFormText } from "@/lib/form-values";
import { getAuthedSupabase } from "@/lib/erp-data";
import {
  buildLeadConversionDraft,
  findExistingClientForLead,
} from "@/lib/marketing-leads";
import type { ProjectType } from "@/lib/project-rules";
import { percentInputToTaxRate } from "@/lib/sales-tax";
import {
  getInvoiceDiscountSchemaHint,
  getInvoiceItemSchemaHint,
  getVendorBillSchemaHint,
} from "@/lib/supabase-schema-errors";
import type { ProjectStatus, TaskStatus } from "@/types/erp";
import { parseMailedOn, parsePotentialScore, type OutreachProposalRow } from "@/lib/outreach";
import { getDesignState, readApprovals } from "@/lib/outreach-approvals";
import { readOutreachItems } from "@/lib/outreach-items";
import type { EstimateStatus, MarketingLeadStatus } from "@/types/erp";
import type { ClientRow, MarketingLeadRow } from "@/types/database";

function text(formData: FormData, key: string): string | null {
  const value = String(formData.get(key) ?? "").trim();
  return value ? value : null;
}

function money(formData: FormData, key: string): number {
  return toNumber(text(formData, key));
}

function parseInvoiceDiscount(formData: FormData) {
  const type = normalizeDiscountType(text(formData, "discount_type"));
  const value = Math.max(money(formData, "discount_value"), 0);

  return type && value > 0 ? { type, value } : { type: null, value: 0 };
}

function checkbox(formData: FormData, key: string): boolean {
  return formData.get(key) === "on";
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const MARKETING_LEAD_STATUSES = new Set<MarketingLeadStatus>([
  "new",
  "contacted",
  "quoted",
  "won",
  "lost",
  "spam",
]);

type AuthedSupabaseClient = Awaited<
  ReturnType<typeof getAuthedSupabase>
>["supabase"];

type PurchaseOrderItemInput = {
  clientId: string | null;
  jobId: string | null;
  item: string;
  unitPrice: number;
  qty: number;
};

type PurchaseOrderSpec = {
  items?: PurchaseOrderItemInput[];
  meta?: {
    deletedAt?: string;
    previousStatus?: string;
  };
};

type InvoiceItemInput = {
  purchaseOrderId: string | null;
  jobId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  isTaxable: boolean;
  taxRate: number;
};

function parsePurchaseOrderSpec(value: string | null): PurchaseOrderSpec {
  if (!value) {
    return {};
  }

  try {
    const parsed = JSON.parse(value) as PurchaseOrderSpec;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function parseInvoiceItems(formData: FormData): InvoiceItemInput[] {
  const rawItems = text(formData, "invoice_items_json");

  if (!rawItems) {
    return [
      {
        purchaseOrderId: null,
        jobId: null,
        description: text(formData, "description") ?? "Design service",
        quantity: toNumber(text(formData, "quantity")) || 1,
        unitPrice: money(formData, "unit_price"),
        isTaxable: checkbox(formData, "is_taxable"),
        taxRate: percentInputToTaxRate(toNumber(text(formData, "tax_rate"))),
      },
    ];
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(rawItems);
  } catch {
    parsed = [];
  }

  const items = Array.isArray(parsed)
    ? parsed
        .map((item) => {
          const source = item as Partial<InvoiceItemInput>;

          return {
            purchaseOrderId:
              String(source.purchaseOrderId ?? "").trim() || null,
            jobId: String(source.jobId ?? "").trim() || null,
            description:
              String(source.description ?? "").trim() || "Design service",
            quantity: toNumber(source.quantity) || 1,
            unitPrice: toNumber(source.unitPrice),
            isTaxable: Boolean(source.isTaxable),
            taxRate: toNumber(source.taxRate),
          };
        })
        .filter((item) => item.description && item.quantity > 0)
    : [];

  return items.length > 0 ? items : parseInvoiceItems(new FormData());
}

function parsePurchaseOrderItems(formData: FormData): {
  items: PurchaseOrderItemInput[];
  total: number;
  spec: string | null;
} {
  const rawItems = text(formData, "po_items_json");

  if (!rawItems) {
    return {
      items: [],
      total: money(formData, "amount"),
      spec: text(formData, "spec"),
    };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(rawItems);
  } catch {
    parsed = [];
  }

  const items = Array.isArray(parsed)
    ? parsed
        .map((item) => {
          const source = item as Partial<PurchaseOrderItemInput>;

          return {
            clientId: String(source.clientId ?? "").trim() || null,
            jobId: String(source.jobId ?? "").trim() || null,
            item: String(source.item ?? "").trim(),
            unitPrice: toNumber(source.unitPrice),
            qty: toNumber(source.qty) || 1,
          };
        })
        .filter((item) => item.item && item.unitPrice >= 0 && item.qty > 0)
    : [];

  const total = roundMoney(
    items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0),
  );

  return {
    items,
    total,
    spec: JSON.stringify({ items }),
  };
}

async function generateVendorBillNumber({
  supabase,
  vendorId,
  receivedDate,
  currentBillId,
}: {
  supabase: AuthedSupabaseClient;
  vendorId: string;
  receivedDate: string;
  currentBillId?: string | null;
}) {
  const { data: vendor } = await supabase
    .from("vendors")
    .select("name")
    .eq("id", vendorId)
    .single();
  const vendorName = vendor?.name ?? vendorId;
  const prefix = `${getVendorCode(vendorName)}-${getDateNumberToken(
    receivedDate,
  )}`;
  const { data: existingBills } = await supabase
    .from("vendor_bills")
    .select("id,bill_number")
    .eq("vendor_id", vendorId)
    .eq("received_date", receivedDate);
  const comparableBills = (existingBills ?? []).filter(
    (bill) => bill.id !== currentBillId,
  );
  const maxGeneratedSequence = comparableBills.reduce((max, bill) => {
    const suffix = String(bill.bill_number ?? "").match(
      new RegExp(`^${prefix}-(\\d{2})$`),
    )?.[1];

    return Math.max(max, suffix ? Number(suffix) : 0);
  }, 0);
  const sequence = Math.max(maxGeneratedSequence, comparableBills.length) + 1;

  return buildGeneratedVendorBillNumber({
    vendorName,
    receivedDate,
    sequence,
  });
}

async function generatePurchaseOrderNumber({
  supabase,
  orderDate,
  currentOrderId,
}: {
  supabase: AuthedSupabaseClient;
  orderDate: string;
  currentOrderId?: string | null;
}) {
  const { data: existingOrders } = await supabase
    .from("purchase_orders")
    .select("id,po_number")
    .eq("order_date", orderDate);
  const comparableOrders = (existingOrders ?? []).filter(
    (order) => order.id !== currentOrderId,
  );
  const prefix = `PO-${getDateNumberToken(orderDate)}`;
  const maxGeneratedSequence = comparableOrders.reduce((max, order) => {
    const suffix = String(order.po_number ?? "").match(
      new RegExp(`^${prefix}-(\\d{2})$`),
    )?.[1];

    return Math.max(max, suffix ? Number(suffix) : 0);
  }, 0);
  const sequence = Math.max(maxGeneratedSequence, comparableOrders.length) + 1;

  return buildGeneratedPurchaseOrderNumber({
    orderDate,
    sequence,
  });
}

export async function createClientAction(formData: FormData) {
  const { supabase } = await getAuthedSupabase("/clients");
  await supabase.from("clients").insert({
    name: text(formData, "name") ?? "New contact",
    company_name: text(formData, "company_name"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    address: text(formData, "address"),
    memo: text(formData, "memo"),
  });
  revalidatePath("/clients");
  revalidatePath("/");
}

export async function updateClientAction(formData: FormData) {
  const clientId = text(formData, "client_id");

  if (!clientId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/clients");
  await supabase
    .from("clients")
    .update({
      name: text(formData, "name") ?? "New contact",
      company_name: text(formData, "company_name"),
      email: text(formData, "email"),
      phone: text(formData, "phone"),
      address: text(formData, "address"),
      memo: text(formData, "memo"),
    })
    .eq("id", clientId);

  revalidatePath("/clients");
  revalidatePath("/");
}

export async function deleteClientAction(formData: FormData) {
  const clientId = text(formData, "client_id");

  if (!clientId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/clients");
  await supabase.from("clients").delete().eq("id", clientId);

  revalidatePath("/clients");
  revalidatePath("/");
}

export async function updateMarketingLeadAction(formData: FormData) {
  const leadId = text(formData, "lead_id");
  const status = text(formData, "status") as MarketingLeadStatus | null;

  if (!leadId || !status || !MARKETING_LEAD_STATUSES.has(status)) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/leads");
  const { error } = await supabase
    .from("marketing_leads")
    .update({
      status,
      lost_reason: text(formData, "lost_reason"),
      memo: text(formData, "memo"),
    })
    .eq("id", leadId);

  if (error) {
    throw new Error(`Lead 상태 저장 실패: ${error.message}`);
  }

  revalidatePath("/leads");
  revalidatePath("/dashboard");
  revalidatePath("/");
}

export async function markMarketingLeadSpamAction(formData: FormData) {
  const leadId = text(formData, "lead_id");

  if (!leadId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/leads");
  const { error } = await supabase
    .from("marketing_leads")
    .update({ status: "spam" })
    .eq("id", leadId);

  if (error) {
    throw new Error(`Lead spam 처리 실패: ${error.message}`);
  }

  revalidatePath("/leads");
  revalidatePath("/dashboard");
  revalidatePath("/");
}

export async function deleteMarketingLeadAction(formData: FormData) {
  const leadId = text(formData, "lead_id");

  if (!leadId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/leads");
  const { error } = await supabase
    .from("marketing_leads")
    .delete()
    .eq("id", leadId)
    .is("converted_client_id", null)
    .is("converted_job_id", null);

  if (error) {
    throw new Error(`Lead 삭제 실패: ${error.message}`);
  }

  revalidatePath("/leads");
  revalidatePath("/dashboard");
  revalidatePath("/");
}

export async function convertMarketingLeadAction(formData: FormData) {
  const leadId = text(formData, "lead_id");

  if (!leadId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/leads");
  const [leadResult, clientsResult] = await Promise.all([
    supabase.from("marketing_leads").select("*").eq("id", leadId).single(),
    supabase.from("clients").select("*"),
  ]);

  if (leadResult.error || !leadResult.data) {
    throw new Error(
      `Lead 조회 실패: ${leadResult.error?.message ?? "not found"}`,
    );
  }

  if (clientsResult.error) {
    throw new Error(`Client 조회 실패: ${clientsResult.error.message}`);
  }

  const lead = leadResult.data as MarketingLeadRow;
  const clients = (clientsResult.data ?? []) as ClientRow[];
  const existingClient = findExistingClientForLead(clients, lead);
  let clientId = existingClient?.id ?? null;

  if (!clientId) {
    const draft = buildLeadConversionDraft({
      lead,
      clientId: "pending-client",
      today: todayIso(),
    });
    const { data: createdClient, error: clientError } = await supabase
      .from("clients")
      .insert(draft.clientInsert)
      .select("id")
      .single();

    if (clientError || !createdClient?.id) {
      throw new Error(
        `Client 생성 실패: ${clientError?.message ?? "missing id"}`,
      );
    }

    clientId = createdClient.id;
  }

  if (!clientId) {
    throw new Error("Client 연결 실패: missing id");
  }

  const draft = buildLeadConversionDraft({
    lead,
    clientId,
    today: todayIso(),
  });
  const { data: createdJob, error: jobError } = await supabase
    .from("jobs")
    .insert(draft.jobInsert)
    .select("id")
    .single();

  if (jobError || !createdJob?.id) {
    throw new Error(`Job 생성 실패: ${jobError?.message ?? "missing id"}`);
  }

  const { error: leadError } = await supabase
    .from("marketing_leads")
    .update({
      ...draft.leadUpdate,
      converted_job_id: createdJob.id,
    })
    .eq("id", leadId);

  if (leadError) {
    throw new Error(`Lead 전환 저장 실패: ${leadError.message}`);
  }

  revalidatePath("/leads");
  revalidatePath("/clients");
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  revalidatePath("/");
}

const OUTREACH_OUTCOMES = new Set(["won", "lost", "on_hold"]);

export async function updateOutreachAction(formData: FormData) {
  const id = text(formData, "proposal_id");
  if (!id) {
    return;
  }

  const selected = text(formData, "outcome");
  const outcome = selected && OUTREACH_OUTCOMES.has(selected) ? selected : null;
  const { supabase } = await getAuthedSupabase("/outreach");
  const { error } = await supabase
    .from("outreach_proposals")
    .update({
      outcome,
      outcome_at: outcome ? new Date().toISOString() : null,
      memo: text(formData, "memo"),
    })
    .eq("id", id);

  if (error) {
    throw new Error(`제안 저장 실패: ${error.message}`);
  }

  revalidatePath("/outreach");
}

export async function updateOutreachMailingAction(formData: FormData) {
  const id = text(formData, "proposal_id");
  const mailedOn = parseMailedOn(
    formData.get("mailed") === "on",
    text(formData, "mailed_on"),
  );
  if (!id || mailedOn === undefined) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/outreach");
  // Records a letter that already went out, so a block does not refuse it.
  const { error } = await supabase
    .from("outreach_proposals")
    .update({ mailed_on: mailedOn })
    .eq("id", id);

  if (error) {
    throw new Error(`우편 발송 저장 실패: ${error.message}`);
  }

  revalidatePath("/outreach");
}

/** Saved straight from the list, so a failure comes back to the row instead of closing the page. */
export async function updateOutreachPotentialAction(
  id: string,
  value: string,
): Promise<{ error: string | null }> {
  const score = parsePotentialScore(value);
  if (typeof id !== "string" || !id || score === undefined) {
    return { error: "1부터 10까지만 저장할 수 있습니다." };
  }

  const { supabase } = await getAuthedSupabase("/outreach");
  const { data, error } = await supabase
    .from("outreach_proposals")
    .update({ potential_score: score })
    .eq("id", id)
    .select("id");

  if (error || data.length === 0) {
    console.error("Outreach potential score failed.", error);
    return { error: "저장하지 못했습니다. 다시 골라 주세요." };
  }

  revalidatePath("/outreach");
  return { error: null };
}

/** Everything the approvals and the block list show depends on the same records. */
function revalidateOutreach() {
  revalidatePath("/outreach", "layout");
}

export async function decideOutreachDesignAction(formData: FormData) {
  const id = text(formData, "proposal_id");
  const decision = text(formData, "decision");
  const note = text(formData, "note");
  if (
    !id ||
    (decision !== "approved" && decision !== "changes") ||
    // "Change it" says nothing without what to change.
    (decision === "changes" && !note)
  ) {
    return;
  }

  const { supabase, user } = await getAuthedSupabase("/outreach/approvals");
  const { items, error: readError } = await readOutreachItems(supabase);
  if (readError) {
    throw new Error(`시안 조회 실패: ${readError.message}`);
  }
  const item = items.find((row) => row.id === id);
  if (!item || !getDesignState(item)) {
    revalidateOutreach();
    return;
  }

  const { error } = await supabase.from("outreach_approvals").upsert(
    {
      proposal_id: id,
      kind: "design",
      decision,
      note: decision === "changes" ? note : null,
      decided_by: user.email ?? "Staff",
      decided_at: new Date().toISOString(),
    },
    { onConflict: "proposal_id,kind" },
  );
  if (error) {
    throw new Error(`시안 승인 저장 실패: ${error.message}`);
  }

  revalidateOutreach();
}

/** Approves emails. It does not send or schedule them. */
export async function approveOutreachSendAction(formData: FormData) {
  const asked = new Set(formData.getAll("send").map(String));
  if (asked.size === 0) {
    return;
  }

  const { supabase, user } = await getAuthedSupabase("/outreach/approvals");
  const { items, error: readError } = await readOutreachItems(supabase);
  if (readError) {
    throw new Error(`발송 승인 조회 실패: ${readError.message}`);
  }
  // Read again now: a firm may have answered, or looked, since the page was opened.
  // The address is part of the key, so what is stored is what was on the screen.
  const rows = readApprovals(items)
    .sends.filter(
      (row) =>
        !row.approval &&
        row.holds.length === 0 &&
        asked.has(`${row.id}:${row.kind}:${row.to}`),
    )
    .map((row) => ({
      proposal_id: row.id,
      kind: row.kind,
      decision: "approved",
      note: null,
      to_email: row.to,
      decided_by: user.email ?? "Staff",
      decided_at: new Date().toISOString(),
      scheduled_for: null,
    }));
  if (rows.length > 0) {
    const { error } = await supabase
      .from("outreach_approvals")
      .upsert(rows, { onConflict: "proposal_id,kind" });
    if (error) {
      throw new Error(`발송 승인 저장 실패: ${error.message}`);
    }
  }

  revalidateOutreach();
}

export async function cancelOutreachApprovalAction(formData: FormData) {
  const id = text(formData, "approval_id");
  if (!id) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/outreach/approvals");
  const { error } = await supabase.from("outreach_approvals").delete().eq("id", id);
  if (error) {
    throw new Error(`승인 취소 실패: ${error.message}`);
  }

  revalidateOutreach();
}

/** Ends contact by mail, phone and post, and closes the proposal. */
export async function blockOutreachAction(formData: FormData) {
  const id = text(formData, "proposal_id");
  if (!id) {
    return;
  }

  const { supabase, user } = await getAuthedSupabase("/outreach");
  const { data: firm, error: firmError } = await supabase
    .from("outreach_proposals")
    .select("firm_name, email, website, outcome")
    .eq("id", id)
    .single();
  if (firmError) {
    throw new Error(`업체 조회 실패: ${firmError.message}`);
  }

  const { outcome, ...contact } = firm;
  const { error } = await supabase.from("outreach_blocks").insert({
    ...contact,
    proposal_id: id,
    reason: text(formData, "reason"),
    created_by: user.email ?? "Staff",
  });
  // 23505: someone else blocked it a moment ago.
  if (error && error.code !== "23505") {
    throw new Error(`연락 차단 저장 실패: ${error.message}`);
  }
  if (!outcome || outcome === "on_hold") {
    const { error: outcomeError } = await supabase
      .from("outreach_proposals")
      .update({ outcome: "lost", outcome_at: new Date().toISOString() })
      .eq("id", id);
    if (outcomeError) {
      throw new Error(`결과 저장 실패: ${outcomeError.message}`);
    }
  }

  revalidateOutreach();
}

export async function releaseOutreachBlockAction(formData: FormData) {
  const id = text(formData, "block_id");
  if (!id) {
    return;
  }

  const { supabase, user } = await getAuthedSupabase("/outreach");
  const { error } = await supabase
    .from("outreach_blocks")
    .update({
      released_at: new Date().toISOString(),
      released_by: user.email ?? "Staff",
    })
    .eq("id", id)
    .is("released_at", null);
  if (error) {
    throw new Error(`차단 해제 실패: ${error.message}`);
  }

  revalidateOutreach();
}

export async function markOutreachPageDownAction(formData: FormData) {
  const id = text(formData, "proposal_id");
  if (!id) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/outreach");
  const { error } = await supabase
    .from("outreach_proposals")
    .update({ page_down_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    throw new Error(`제안서 내림 저장 실패: ${error.message}`);
  }

  revalidatePath("/outreach");
}

export async function convertOutreachAction(formData: FormData) {
  const id = text(formData, "proposal_id");
  if (!id) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/outreach");
  const [proposalResult, clientsResult] = await Promise.all([
    supabase.from("outreach_proposals").select("*").eq("id", id).single(),
    supabase.from("clients").select("*"),
  ]);

  if (proposalResult.error) {
    throw new Error(`제안 조회 실패: ${proposalResult.error.message}`);
  }
  if (clientsResult.error) {
    throw new Error(`Client 조회 실패: ${clientsResult.error.message}`);
  }

  const proposal = proposalResult.data as OutreachProposalRow;
  if (proposal.converted_client_id) {
    return;
  }

  let clientId = findExistingClientForLead(
    (clientsResult.data ?? []) as ClientRow[],
    { email: proposal.email, phone: null },
  )?.id;

  if (!clientId) {
    const { data, error } = await supabase
      .from("clients")
      .insert({
        name: proposal.contact_name ?? proposal.firm_name,
        company_name: proposal.firm_name,
        email: proposal.email,
        phone: null,
        address: null,
        memo: `Created from website proposal ${proposal.slug ?? proposal.code}.`,
      })
      .select("id")
      .single();

    if (error) {
      throw new Error(`Client 생성 실패: ${error.message}`);
    }
    clientId = data.id as string;
  }

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .insert({
      client_id: clientId,
      project_id: null,
      name: `Website - ${proposal.firm_name}`,
      type: "web",
      status: "quote",
      start_date: todayIso(),
      due_date: null,
      description: proposal.slug
        ? `https://visualsquare.com/proposals/${proposal.slug}`
        : null,
      quote_amount: 500,
    })
    .select("id")
    .single();

  if (jobError) {
    throw new Error(`Job 생성 실패: ${jobError.message}`);
  }

  const { error } = await supabase
    .from("outreach_proposals")
    .update({
      outcome: "won",
      outcome_at: proposal.outcome === "won"
        ? proposal.outcome_at
        : new Date().toISOString(),
      converted_client_id: clientId,
      converted_job_id: job.id,
    })
    .eq("id", id);

  if (error) {
    throw new Error(`제안 전환 저장 실패: ${error.message}`);
  }

  revalidatePath("/outreach");
  revalidatePath("/clients");
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
}

export async function createProjectAction(formData: FormData) {
  const { supabase } = await getAuthedSupabase("/projects");
  const { data } = await supabase
    .from("projects")
    .insert({
      client_id: text(formData, "client_id"),
      name: text(formData, "name") ?? "Untitled project",
      type: (text(formData, "type") ?? "print") as ProjectType,
      status: (text(formData, "status") ?? "quote") as ProjectStatus,
      start_date: text(formData, "start_date"),
      due_date: text(formData, "due_date"),
      description: text(formData, "description"),
      quote_amount: money(formData, "quote_amount"),
    })
    .select("id")
    .single();

  revalidatePath("/projects");
  revalidatePath("/");

  if (data?.id) {
    redirect(`/projects/${data.id}`);
  }
}

export async function createJobAction(formData: FormData) {
  const { supabase } = await getAuthedSupabase("/jobs");
  const clientId = text(formData, "client_id");

  if (!clientId) {
    throw new Error("Job을 저장하려면 Client를 선택해야 합니다.");
  }

  const { error } = await supabase.from("jobs").insert({
    client_id: clientId,
    project_id: text(formData, "project_id"),
    name: text(formData, "name") ?? "Untitled job",
    type: (text(formData, "type") ?? "print") as ProjectType,
    status: (text(formData, "status") ?? "quote") as ProjectStatus,
    start_date: text(formData, "start_date"),
    due_date: text(formData, "due_date"),
    description: text(formData, "description"),
    quote_amount: money(formData, "quote_amount"),
  });

  if (error) {
    throw new Error(`Job 저장 실패: ${error.message}`);
  }

  revalidatePath("/jobs");
  revalidatePath("/purchasing");
  revalidatePath("/clients");
  revalidatePath("/");
}

export async function updateJobAction(formData: FormData) {
  const jobId = text(formData, "job_id");
  const clientId = text(formData, "client_id");

  if (!jobId) {
    return;
  }

  if (!clientId) {
    throw new Error("Job을 수정하려면 Client를 선택해야 합니다.");
  }

  const { supabase } = await getAuthedSupabase("/jobs");
  const { error } = await supabase
    .from("jobs")
    .update({
      client_id: clientId,
      project_id: text(formData, "project_id"),
      name: text(formData, "name") ?? "Untitled job",
      type: (text(formData, "type") ?? "print") as ProjectType,
      status: (text(formData, "status") ?? "quote") as ProjectStatus,
      start_date: text(formData, "start_date"),
      due_date: text(formData, "due_date"),
      description: text(formData, "description"),
      quote_amount: money(formData, "quote_amount"),
    })
    .eq("id", jobId);

  if (error) {
    throw new Error(`Job 수정 실패: ${error.message}`);
  }

  revalidatePath("/jobs");
  revalidatePath("/purchasing");
  revalidatePath("/clients");
  revalidatePath("/");
}

export async function deleteJobAction(formData: FormData) {
  const jobId = text(formData, "job_id");

  if (!jobId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/jobs");
  const { error } = await supabase.from("jobs").delete().eq("id", jobId);

  if (error) {
    throw new Error(`Job 삭제 실패: ${error.message}`);
  }

  revalidatePath("/jobs");
  revalidatePath("/purchasing");
  revalidatePath("/clients");
  revalidatePath("/");
}

export async function createTaskAction(formData: FormData) {
  const projectId = String(formData.get("project_id"));
  const { supabase } = await getAuthedSupabase(`/projects/${projectId}`);
  await supabase.from("tasks").insert({
    project_id: projectId,
    title: text(formData, "title") ?? "New task",
    assignee: text(formData, "assignee"),
    status: (text(formData, "status") ?? "todo") as TaskStatus,
    due_date: text(formData, "due_date"),
    sort_order: toNumber(text(formData, "sort_order")),
  });
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/");
}

export async function createWorkOrderAction(formData: FormData) {
  const projectId = String(formData.get("project_id"));
  const { supabase } = await getAuthedSupabase(`/projects/${projectId}`);
  await supabase.from("work_orders").insert({
    project_id: projectId,
    spec: text(formData, "spec"),
    requirements: text(formData, "requirements"),
    included_revisions: toNumber(text(formData, "included_revisions")) || 3,
  });
  revalidatePath(`/projects/${projectId}`);
}

export async function createProofVersionAction(formData: FormData) {
  const projectId = String(formData.get("project_id"));
  const workOrderId = String(formData.get("work_order_id"));
  const version = toNumber(text(formData, "version")) || 1;
  const includedRevisions = toNumber(text(formData, "included_revisions")) || 3;
  const approved = checkbox(formData, "client_approved");
  const { supabase } = await getAuthedSupabase(`/projects/${projectId}`);
  await supabase.from("proof_versions").insert({
    work_order_id: workOrderId,
    version,
    file_url: text(formData, "file_url"),
    client_approved: approved,
    approved_at: approved ? new Date().toISOString() : null,
    is_extra_revision: isExtraRevision(version, includedRevisions),
    memo: text(formData, "memo"),
  });
  revalidatePath(`/projects/${projectId}`);
}

export async function createAssetAction(formData: FormData) {
  const projectId = String(formData.get("project_id"));
  const { supabase } = await getAuthedSupabase(`/projects/${projectId}`);
  await supabase.from("assets").insert({
    project_id: projectId,
    work_order_id: text(formData, "work_order_id"),
    kind: text(formData, "kind") ?? "drive_link",
    title: text(formData, "title") ?? "Untitled asset",
    storage_url: text(formData, "storage_url"),
    external_url: text(formData, "external_url"),
    thumbnail_url: text(formData, "thumbnail_url"),
    is_portfolio: checkbox(formData, "is_portfolio"),
    memo: text(formData, "memo"),
  });
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/portfolio");
  revalidatePath("/");
}

export async function createVendorAction(formData: FormData) {
  const { supabase } = await getAuthedSupabase("/purchasing");
  await supabase.from("vendors").insert({
    name: text(formData, "name") ?? "New vendor",
    contact_person: text(formData, "contact_person"),
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    specialty: text(formData, "specialty"),
    memo: text(formData, "memo"),
  });
  revalidatePath("/purchasing");
  revalidatePath("/vendors");
}

export async function updateVendorAction(formData: FormData) {
  const vendorId = text(formData, "vendor_id");

  if (!vendorId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/vendors");
  await supabase
    .from("vendors")
    .update({
      name: text(formData, "name") ?? "New vendor",
      contact_person: text(formData, "contact_person"),
      email: text(formData, "email"),
      phone: text(formData, "phone"),
      specialty: text(formData, "specialty"),
      memo: text(formData, "memo"),
    })
    .eq("id", vendorId);

  revalidatePath("/vendors");
  revalidatePath("/purchasing");
}

export async function deleteVendorAction(formData: FormData) {
  const vendorId = text(formData, "vendor_id");

  if (!vendorId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/vendors");
  await supabase.from("vendors").delete().eq("id", vendorId);

  revalidatePath("/vendors");
  revalidatePath("/purchasing");
}

export async function createPurchaseOrderAction(formData: FormData) {
  const projectId = text(formData, "project_id");
  const returnPath = text(formData, "return_path") ?? "/purchasing";
  const orderItems = parsePurchaseOrderItems(formData);
  const { supabase } = await getAuthedSupabase(returnPath);
  const orderDate = text(formData, "order_date") ?? todayIso();
  const poNumber =
    text(formData, "po_number") ??
    (await generatePurchaseOrderNumber({ supabase, orderDate }));
  const { error } = await supabase.from("purchase_orders").insert({
    project_id: projectId,
    vendor_id: text(formData, "vendor_id"),
    po_number: poNumber,
    order_date: orderDate,
    expected_date: text(formData, "expected_date"),
    spec: orderItems.spec,
    amount: orderItems.total,
    status: text(formData, "status") ?? "ordered",
  });

  if (error) {
    throw new Error(`PO 저장 실패: ${error.message}`);
  }

  revalidatePath("/purchasing");
  revalidatePath("/jobs");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function updatePurchaseOrderAction(formData: FormData) {
  const orderId = text(formData, "purchase_order_id");
  const projectId = text(formData, "project_id");

  if (!orderId) {
    return;
  }

  const orderItems = parsePurchaseOrderItems(formData);
  const { supabase } = await getAuthedSupabase("/purchasing");
  const orderDate = text(formData, "order_date") ?? todayIso();
  const poNumber =
    text(formData, "po_number") ??
    (await generatePurchaseOrderNumber({
      supabase,
      orderDate,
      currentOrderId: orderId,
    }));
  const { error } = await supabase
    .from("purchase_orders")
    .update({
      project_id: projectId,
      vendor_id: text(formData, "vendor_id"),
      po_number: poNumber,
      order_date: orderDate,
      expected_date: text(formData, "expected_date"),
      spec: orderItems.spec,
      amount: orderItems.total,
      status: text(formData, "status") ?? "ordered",
    })
    .eq("id", orderId);

  if (error) {
    throw new Error(`PO 수정 실패: ${error.message}`);
  }

  revalidatePath("/purchasing");
  revalidatePath("/jobs");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function deletePurchaseOrderAction(formData: FormData) {
  const orderId = text(formData, "purchase_order_id");
  const projectId = text(formData, "project_id");

  if (!orderId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/purchasing");
  const { data: order } = await supabase
    .from("purchase_orders")
    .select("spec, status")
    .eq("id", orderId)
    .single();
  const spec = parsePurchaseOrderSpec(order?.spec ?? null);

  await supabase
    .from("purchase_orders")
    .update({
      spec: JSON.stringify({
        ...spec,
        meta: {
          ...(spec.meta ?? {}),
          deletedAt: new Date().toISOString(),
          previousStatus: order?.status ?? "ordered",
        },
      }),
      status: "canceled",
    })
    .eq("id", orderId);

  revalidatePath("/purchasing");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function restorePurchaseOrderAction(formData: FormData) {
  const orderId = text(formData, "purchase_order_id");
  const projectId = text(formData, "project_id");

  if (!orderId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/purchasing");
  const { data: order } = await supabase
    .from("purchase_orders")
    .select("spec")
    .eq("id", orderId)
    .single();
  const spec = parsePurchaseOrderSpec(order?.spec ?? null);
  const previousStatus = spec.meta?.previousStatus ?? "ordered";
  const meta = { ...(spec.meta ?? {}) };
  delete meta.deletedAt;
  delete meta.previousStatus;

  await supabase
    .from("purchase_orders")
    .update({
      spec: JSON.stringify({
        ...spec,
        meta: Object.keys(meta).length > 0 ? meta : undefined,
      }),
      status: previousStatus,
    })
    .eq("id", orderId);

  revalidatePath("/purchasing");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function createVendorBillAction(formData: FormData) {
  const projectId = text(formData, "project_id");
  const returnPath = text(formData, "return_path") ?? "/purchasing";
  const status = text(formData, "status") ?? "received";
  const vendorId = text(formData, "vendor_id");
  const receivedDate = text(formData, "received_date") ?? todayIso();

  if (!vendorId) {
    throw new Error("Bill을 저장하려면 Vendor를 선택해야 합니다.");
  }

  const { supabase } = await getAuthedSupabase(returnPath);
  const billNumber =
    text(formData, "bill_number") ??
    (await generateVendorBillNumber({
      supabase,
      vendorId,
      receivedDate,
    }));
  const { error } = await supabase.from("vendor_bills").insert({
    project_id: projectId,
    vendor_id: vendorId,
    purchase_order_id: text(formData, "purchase_order_id"),
    bill_number: billNumber,
    description: text(formData, "description"),
    received_date: receivedDate,
    due_date: text(formData, "due_date"),
    amount: money(formData, "amount"),
    status,
    paid_date: status === "paid" ? text(formData, "paid_date") ?? todayIso() : null,
    file_url: text(formData, "file_url"),
  });

  if (error) {
    throw new Error(
      `Bill 저장 실패: ${error.message}${getVendorBillSchemaHint(error.message)}`,
    );
  }

  revalidatePath("/purchasing");
  revalidatePath("/jobs");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function updateVendorBillAction(formData: FormData) {
  const billId = text(formData, "vendor_bill_id");
  const projectId = text(formData, "project_id");
  const status = text(formData, "status") ?? "received";
  const vendorId = text(formData, "vendor_id");
  const receivedDate = text(formData, "received_date") ?? todayIso();

  if (!billId) {
    return;
  }

  if (!vendorId) {
    throw new Error("Bill을 수정하려면 Vendor를 선택해야 합니다.");
  }

  const { supabase } = await getAuthedSupabase("/purchasing");
  const billNumber =
    text(formData, "bill_number") ??
    (await generateVendorBillNumber({
      supabase,
      vendorId,
      receivedDate,
      currentBillId: billId,
    }));
  const { error } = await supabase
    .from("vendor_bills")
    .update({
      project_id: projectId,
      vendor_id: vendorId,
      purchase_order_id: text(formData, "purchase_order_id"),
      bill_number: billNumber,
      description: text(formData, "description"),
      received_date: receivedDate,
      due_date: text(formData, "due_date"),
      amount: money(formData, "amount"),
      status,
      paid_date: status === "paid" ? text(formData, "paid_date") ?? todayIso() : null,
      file_url: text(formData, "file_url"),
    })
    .eq("id", billId);

  if (error) {
    throw new Error(
      `Bill 수정 실패: ${error.message}${getVendorBillSchemaHint(error.message)}`,
    );
  }

  revalidatePath("/purchasing");
  revalidatePath("/jobs");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function updateVendorBillPaymentStatusAction(formData: FormData) {
  const billId = text(formData, "vendor_bill_id");
  const projectId = text(formData, "project_id");
  const status = text(formData, "status") ?? "received";

  if (!billId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/purchasing");
  const { error } = await supabase
    .from("vendor_bills")
    .update({
      status,
      paid_date: status === "paid" ? todayIso() : null,
    })
    .eq("id", billId);

  if (error) {
    throw new Error(`Bill payment status 수정 실패: ${error.message}`);
  }

  revalidatePath("/purchasing");
  revalidatePath("/jobs");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function deleteVendorBillAction(formData: FormData) {
  const billId = text(formData, "vendor_bill_id");
  const projectId = text(formData, "project_id");

  if (!billId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/purchasing");
  await supabase.from("vendor_bills").delete().eq("id", billId);

  revalidatePath("/purchasing");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function createInvoiceAction(formData: FormData) {
  const projectId = optionalFormText(formData, "project_id");
  const returnPath = text(formData, "return_path") ?? "/invoices";
  const issueDate = text(formData, "issue_date") ?? todayIso();
  const terms = (text(formData, "terms") ?? "net_30") as PaymentTerms;
  const invoiceItems = parseInvoiceItems(formData);
  const discountInput = parseInvoiceDiscount(formData);
  const draft = calculateInvoiceDraft(
    invoiceItems.map((item) => ({
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      isTaxable: item.isTaxable,
      taxRate: item.taxRate,
    })),
    discountInput,
  );
  const { supabase } = await getAuthedSupabase(returnPath);
  const { count } = await supabase
    .from("invoices")
    .select("id", { count: "exact", head: true });
  const invoiceNumber =
    text(formData, "invoice_number") ??
    `VS-${issueDate.slice(0, 4)}-${String((count ?? 0) + 1).padStart(4, "0")}`;

  const { data, error: invoiceError } = await supabase
    .from("invoices")
    .insert({
      project_id: projectId,
      client_id: text(formData, "client_id"),
      invoice_number: invoiceNumber,
      issue_date: issueDate,
      terms,
      due_date: text(formData, "due_date") ?? addPaymentTermDays(issueDate, terms),
      status: text(formData, "status") ?? "draft",
      subtotal: draft.subtotal,
      discount_type: discountInput.type,
      discount_value: discountInput.value,
      discount: draft.discount,
      tax: draft.tax,
      total: draft.total,
      paid_amount: money(formData, "paid_amount"),
      paid_date: text(formData, "paid_date"),
    })
    .select("id")
    .single();

  if (invoiceError) {
    throw new Error(
      `Invoice 저장 실패: ${invoiceError.message}${getInvoiceDiscountSchemaHint(
        invoiceError.message,
      )}`,
    );
  }

  if (data?.id) {
    const { error: itemError } = await supabase.from("invoice_items").insert(
      invoiceItems.map((item) => ({
        invoice_id: data.id,
        purchase_order_id: item.purchaseOrderId,
        job_id: item.jobId,
        description: item.description,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        amount: roundMoney(item.quantity * item.unitPrice),
        is_taxable: item.isTaxable,
        tax_rate: item.taxRate,
      })),
    );

    if (itemError) {
      await supabase.from("invoices").delete().eq("id", data.id);
      throw new Error(
        `Invoice item 저장 실패: ${itemError.message}${getInvoiceItemSchemaHint(
          itemError.message,
        )}`,
      );
    }
  }

  revalidatePath("/invoices");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function updateInvoiceAction(formData: FormData) {
  const invoiceId = text(formData, "invoice_id");
  const projectId = optionalFormText(formData, "project_id");
  const issueDate = text(formData, "issue_date") ?? todayIso();
  const terms = (text(formData, "terms") ?? "net_30") as PaymentTerms;
  const invoiceItems = parseInvoiceItems(formData);
  const discountInput = parseInvoiceDiscount(formData);
  const draft = calculateInvoiceDraft(
    invoiceItems.map((item) => ({
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      isTaxable: item.isTaxable,
      taxRate: item.taxRate,
    })),
    discountInput,
  );

  if (!invoiceId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/invoices");
  const { error: invoiceError } = await supabase
    .from("invoices")
    .update({
      project_id: projectId,
      client_id: text(formData, "client_id"),
      invoice_number: text(formData, "invoice_number") ?? `VS-${Date.now()}`,
      issue_date: issueDate,
      terms,
      due_date:
        text(formData, "due_date") ?? addPaymentTermDays(issueDate, terms),
      status: text(formData, "status") ?? "draft",
      subtotal: draft.subtotal,
      discount_type: discountInput.type,
      discount_value: discountInput.value,
      discount: draft.discount,
      tax: draft.tax,
      total: draft.total,
      paid_amount: money(formData, "paid_amount"),
      paid_date: text(formData, "paid_date"),
    })
    .eq("id", invoiceId);

  if (invoiceError) {
    throw new Error(
      `Invoice 수정 실패: ${invoiceError.message}${getInvoiceDiscountSchemaHint(
        invoiceError.message,
      )}`,
    );
  }

  const { error: deleteItemsError } = await supabase
    .from("invoice_items")
    .delete()
    .eq("invoice_id", invoiceId);

  if (deleteItemsError) {
    throw new Error(`Invoice item 삭제 실패: ${deleteItemsError.message}`);
  }

  const { error: insertItemsError } = await supabase.from("invoice_items").insert(
    invoiceItems.map((item) => ({
      invoice_id: invoiceId,
      purchase_order_id: item.purchaseOrderId,
      job_id: item.jobId,
      description: item.description,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      amount: roundMoney(item.quantity * item.unitPrice),
      is_taxable: item.isTaxable,
      tax_rate: item.taxRate,
    })),
  );

  if (insertItemsError) {
    throw new Error(
      `Invoice item 수정 실패: ${
        insertItemsError.message
      }${getInvoiceItemSchemaHint(insertItemsError.message)}`,
    );
  }

  revalidatePath("/invoices");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

export async function deleteInvoiceAction(formData: FormData) {
  const invoiceId = text(formData, "invoice_id");
  const projectId = text(formData, "project_id");

  if (!invoiceId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/invoices");
  await supabase.from("invoices").delete().eq("id", invoiceId);

  revalidatePath("/invoices");
  if (projectId) {
    revalidatePath(`/projects/${projectId}`);
  }
  revalidatePath("/");
}

const ESTIMATE_STATUSES = new Set<EstimateStatus>([
  "draft",
  "sent",
  "accepted",
  "declined",
]);

type EstimateItemInput = {
  description: string;
  quantity: number;
  unitPrice: number;
  isTaxable: boolean;
  taxRate: number;
};

function parseEstimateItems(formData: FormData): EstimateItemInput[] {
  const rawItems = text(formData, "estimate_items_json");
  let parsed: unknown = [];

  try {
    parsed = rawItems ? JSON.parse(rawItems) : [];
  } catch {
    parsed = [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map((item) => {
      const source = item as Partial<EstimateItemInput>;

      return {
        description: String(source.description ?? "").trim(),
        quantity: toNumber(source.quantity) || 1,
        unitPrice: Math.max(toNumber(source.unitPrice), 0),
        isTaxable: Boolean(source.isTaxable),
        taxRate: Math.max(toNumber(source.taxRate), 0),
      };
    })
    .filter((item) => item.description && item.quantity > 0);
}

function parseEstimateStatus(formData: FormData): EstimateStatus {
  const status = text(formData, "status") as EstimateStatus | null;
  return status && ESTIMATE_STATUSES.has(status) ? status : "draft";
}

function estimatePayload(formData: FormData, items: EstimateItemInput[]) {
  const issueDate = text(formData, "issue_date") ?? todayIso();
  const draft = calculateInvoiceDraft(
    items.map((item) => ({
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      isTaxable: item.isTaxable,
      taxRate: item.taxRate,
    })),
  );

  return {
    client_id: text(formData, "client_id"),
    job_id: optionalFormText(formData, "job_id"),
    issue_date: issueDate,
    valid_until:
      text(formData, "valid_until") ?? getDefaultEstimateValidUntil(issueDate),
    status: parseEstimateStatus(formData),
    subtotal: draft.subtotal,
    tax: draft.tax,
    total: draft.total,
    notes: (() => {
      const notes = text(formData, "notes");
      return notes ? normalizeLineBreaks(notes) : null;
    })(),
  };
}

function estimateItemRows(estimateId: string, items: EstimateItemInput[]) {
  return items.map((item, index) => ({
    estimate_id: estimateId,
    position: index,
    description: item.description,
    quantity: item.quantity,
    unit_price: item.unitPrice,
    amount: roundMoney(item.quantity * item.unitPrice),
    is_taxable: item.isTaxable,
    tax_rate: item.taxRate,
  }));
}

export async function createEstimateAction(formData: FormData) {
  const items = parseEstimateItems(formData);

  if (items.length === 0) {
    throw new Error("Estimate 항목을 하나 이상 입력해 주세요.");
  }

  const payload = estimatePayload(formData, items);

  if (!payload.client_id) {
    throw new Error("고객을 선택해 주세요.");
  }

  const { supabase } = await getAuthedSupabase("/estimates");
  let estimateNumber = text(formData, "estimate_number");

  if (!estimateNumber) {
    const { data: existing } = await supabase
      .from("estimates")
      .select("estimate_number")
      .like("estimate_number", `EST-${payload.issue_date.slice(0, 4)}-%`);

    estimateNumber = buildNextEstimateNumber(
      (existing ?? []).map((row) => String(row.estimate_number)),
      payload.issue_date,
    );
  }

  const { data, error: estimateError } = await supabase
    .from("estimates")
    .insert({ ...payload, estimate_number: estimateNumber })
    .select("id")
    .single();

  if (estimateError || !data?.id) {
    throw new Error(
      `Estimate 저장 실패: ${estimateError?.message ?? "알 수 없는 오류"}`,
    );
  }

  const { error: itemError } = await supabase
    .from("estimate_items")
    .insert(estimateItemRows(data.id, items));

  if (itemError) {
    await supabase.from("estimates").delete().eq("id", data.id);
    throw new Error(`Estimate 항목 저장 실패: ${itemError.message}`);
  }

  revalidatePath("/estimates");
}

export async function updateEstimateAction(formData: FormData) {
  const estimateId = text(formData, "estimate_id");

  if (!estimateId) {
    return;
  }

  const items = parseEstimateItems(formData);

  if (items.length === 0) {
    throw new Error("Estimate 항목을 하나 이상 입력해 주세요.");
  }

  const payload = estimatePayload(formData, items);
  const estimateNumber = text(formData, "estimate_number");
  const { supabase } = await getAuthedSupabase("/estimates");
  const { error: estimateError } = await supabase
    .from("estimates")
    .update({
      ...payload,
      ...(estimateNumber ? { estimate_number: estimateNumber } : {}),
    })
    .eq("id", estimateId);

  if (estimateError) {
    throw new Error(`Estimate 수정 실패: ${estimateError.message}`);
  }

  const { error: deleteItemsError } = await supabase
    .from("estimate_items")
    .delete()
    .eq("estimate_id", estimateId);

  if (deleteItemsError) {
    throw new Error(`Estimate 항목 삭제 실패: ${deleteItemsError.message}`);
  }

  const { error: insertItemsError } = await supabase
    .from("estimate_items")
    .insert(estimateItemRows(estimateId, items));

  if (insertItemsError) {
    throw new Error(`Estimate 항목 수정 실패: ${insertItemsError.message}`);
  }

  revalidatePath("/estimates");
}

export async function deleteEstimateAction(formData: FormData) {
  const estimateId = text(formData, "estimate_id");

  if (!estimateId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/estimates");
  const { error } = await supabase.from("estimates").delete().eq("id", estimateId);

  if (error) {
    throw new Error(`Estimate 삭제 실패: ${error.message}`);
  }

  revalidatePath("/estimates");
}

export async function createBankAccountAction(formData: FormData) {
  const { supabase } = await getAuthedSupabase("/accounting");
  const { error } = await supabase.from("bank_accounts").insert({
    name: text(formData, "name") ?? "New account",
    institution: text(formData, "institution"),
    account_type: text(formData, "account_type") ?? "checking",
    last4: text(formData, "last4"),
    starting_balance: money(formData, "starting_balance"),
    opened_date: text(formData, "opened_date"),
    memo: text(formData, "memo"),
  });

  if (error) {
    throw new Error(`계좌 저장 실패: ${error.message}`);
  }

  revalidatePath("/accounting");
  revalidatePath("/");
}

export async function updateBankAccountAction(formData: FormData) {
  const accountId = text(formData, "bank_account_id");

  if (!accountId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/accounting");
  const { error } = await supabase
    .from("bank_accounts")
    .update({
      name: text(formData, "name") ?? "New account",
      institution: text(formData, "institution"),
      account_type: text(formData, "account_type") ?? "checking",
      last4: text(formData, "last4"),
      starting_balance: money(formData, "starting_balance"),
      opened_date: text(formData, "opened_date"),
      is_active: checkbox(formData, "is_active"),
      memo: text(formData, "memo"),
    })
    .eq("id", accountId);

  if (error) {
    throw new Error(`계좌 수정 실패: ${error.message}`);
  }

  revalidatePath("/accounting");
  revalidatePath("/");
}

export async function deleteBankAccountAction(formData: FormData) {
  const accountId = text(formData, "bank_account_id");

  if (!accountId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/accounting");
  const { error } = await supabase
    .from("bank_accounts")
    .delete()
    .eq("id", accountId);

  if (error) {
    throw new Error(
      `계좌 삭제 실패: 거래 기록이 있는 계좌는 삭제할 수 없습니다. (${error.message})`,
    );
  }

  revalidatePath("/accounting");
  revalidatePath("/");
}

function transactionPayload(formData: FormData) {
  const amount = money(formData, "amount");

  if (amount <= 0) {
    throw new Error("거래 금액은 0보다 커야 합니다.");
  }

  const bankAccountId = text(formData, "bank_account_id");

  if (!bankAccountId) {
    throw new Error("거래를 저장하려면 계좌를 선택해야 합니다.");
  }

  return {
    bank_account_id: bankAccountId,
    txn_date: text(formData, "txn_date") ?? todayIso(),
    type: (text(formData, "type") ?? "expense") as
      | "client_payment"
      | "other_income"
      | "vendor_payment"
      | "expense",
    amount,
    payee: text(formData, "payee"),
    category: text(formData, "category"),
    payment_method: text(formData, "payment_method"),
    description: text(formData, "description"),
    memo: text(formData, "memo"),
    client_id: text(formData, "client_id"),
    vendor_id: text(formData, "vendor_id"),
    invoice_id: text(formData, "invoice_id"),
    vendor_bill_id: text(formData, "vendor_bill_id"),
  };
}

async function syncLinkedInvoice(
  supabase: AuthedSupabaseClient,
  invoiceId: string | null | undefined,
) {
  if (!invoiceId) {
    return;
  }

  // Core columns that always exist. Kept separate from the optional Stripe
  // column below so a missing/older schema can never silently break the sync
  // (a single missing column used to abort the whole update, leaving linked
  // invoices stuck on "sent").
  const { data: invoice, error: invoiceError } = await supabase
    .from("invoices")
    .select("total, status, paid_amount")
    .eq("id", invoiceId)
    .single();

  if (invoiceError || !invoice) {
    console.error(
      `syncLinkedInvoice: failed to load invoice ${invoiceId}`,
      invoiceError,
    );
    return;
  }

  // Stripe reconciliation is optional and may be absent in some environments;
  // tolerate a missing column instead of aborting the sync.
  const { data: stripeRow } = await supabase
    .from("invoices")
    .select("stripe_payment_status")
    .eq("id", invoiceId)
    .single();

  const { data: payments } = await supabase
    .from("account_transactions")
    .select("amount, txn_date")
    .eq("invoice_id", invoiceId)
    .eq("type", "client_payment");
  const update = buildInvoiceSyncUpdate(
    { ...invoice, stripe_payment_status: stripeRow?.stripe_payment_status ?? null },
    payments ?? [],
  );

  if (update) {
    const { error: updateError } = await supabase
      .from("invoices")
      .update(update)
      .eq("id", invoiceId);

    if (updateError) {
      console.error(
        `syncLinkedInvoice: failed to update invoice ${invoiceId}`,
        updateError,
      );
    }
  }
}

async function syncLinkedVendorBill(
  supabase: AuthedSupabaseClient,
  vendorBillId: string | null | undefined,
) {
  if (!vendorBillId) {
    return;
  }

  const { data: payments } = await supabase
    .from("account_transactions")
    .select("amount, txn_date")
    .eq("vendor_bill_id", vendorBillId)
    .eq("type", "vendor_payment");

  await supabase
    .from("vendor_bills")
    .update(buildVendorBillSyncUpdate(payments ?? []))
    .eq("id", vendorBillId);
}

async function syncTransactionLinks(
  supabase: AuthedSupabaseClient,
  links: {
    invoice_id?: string | null;
    vendor_bill_id?: string | null;
  }[],
) {
  const invoiceIds = [
    ...new Set(links.map((link) => link.invoice_id).filter(Boolean)),
  ];
  const vendorBillIds = [
    ...new Set(links.map((link) => link.vendor_bill_id).filter(Boolean)),
  ];

  for (const invoiceId of invoiceIds) {
    await syncLinkedInvoice(supabase, invoiceId);
  }

  for (const vendorBillId of vendorBillIds) {
    await syncLinkedVendorBill(supabase, vendorBillId);
  }
}

function revalidateAccountingPaths() {
  revalidatePath("/accounting");
  revalidatePath("/invoices");
  revalidatePath("/purchasing");
  revalidatePath("/");
}

export async function createTransactionAction(formData: FormData) {
  const { supabase } = await getAuthedSupabase("/accounting");
  const payload = transactionPayload(formData);
  const { error } = await supabase
    .from("account_transactions")
    .insert(payload);

  if (error) {
    throw new Error(`거래 저장 실패: ${error.message}`);
  }

  await syncTransactionLinks(supabase, [payload]);
  revalidateAccountingPaths();
}

export async function updateTransactionAction(formData: FormData) {
  const transactionId = text(formData, "transaction_id");

  if (!transactionId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/accounting");
  const payload = transactionPayload(formData);
  const { data: previous } = await supabase
    .from("account_transactions")
    .select("invoice_id, vendor_bill_id")
    .eq("id", transactionId)
    .single();
  const { error } = await supabase
    .from("account_transactions")
    .update(payload)
    .eq("id", transactionId);

  if (error) {
    throw new Error(`거래 수정 실패: ${error.message}`);
  }

  await syncTransactionLinks(supabase, [payload, previous ?? {}]);
  revalidateAccountingPaths();
}

export async function deleteTransactionAction(formData: FormData) {
  const transactionId = text(formData, "transaction_id");

  if (!transactionId) {
    return;
  }

  const { supabase } = await getAuthedSupabase("/accounting");
  const { data: previous } = await supabase
    .from("account_transactions")
    .select("invoice_id, vendor_bill_id")
    .eq("id", transactionId)
    .single();
  const { error } = await supabase
    .from("account_transactions")
    .delete()
    .eq("id", transactionId);

  if (error) {
    throw new Error(`거래 삭제 실패: ${error.message}`);
  }

  await syncTransactionLinks(supabase, [previous ?? {}]);
  revalidateAccountingPaths();
}
