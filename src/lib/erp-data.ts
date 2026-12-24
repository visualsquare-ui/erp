import { redirect } from "next/navigation";

import { getLoginRedirectPath } from "@/lib/auth-routes";
import {
  EMPTY_OUTREACH_STATS,
  type OutreachEventRow,
  type OutreachItem,
  type OutreachProposalRow,
  type OutreachStats,
} from "@/lib/outreach";
import {
  readVisits,
  toViewStats,
  type OutreachVisitRow,
} from "@/lib/outreach-visits";
import { createClient } from "@/lib/supabase/server";
import type {
  AccountTransactionRow,
  AssetRow,
  BankAccountRow,
  ClientRow,
  EstimateItemRow,
  EstimateRow,
  InvoiceItemRow,
  InvoiceRow,
  JobRow,
  MarketingLeadRow,
  ProjectRow,
  ProofVersionRow,
  PurchaseOrderRow,
  TaskRow,
  VendorBillRow,
  VendorRow,
  WorkOrderRow,
} from "@/types/database";

function isPurchaseOrderDeleted(order: PurchaseOrderRow) {
  if (!order.spec) {
    return false;
  }

  try {
    const spec = JSON.parse(order.spec) as {
      meta?: { deletedAt?: string };
    };

    return Boolean(spec.meta?.deletedAt);
  } catch {
    return false;
  }
}

function throwIfSupabaseError(
  error: { message: string } | null,
  label: string,
) {
  if (error) {
    throw new Error(`${label}: ${error.message}`);
  }
}

function getMissingJobsTableMessage(error: { message: string } | null) {
  if (!error) {
    return null;
  }

  if (error.message.includes("public.jobs")) {
    return "Supabase에 jobs 테이블이 아직 없습니다. supabase/migrations/202605230002_jobs_first_schema.sql 을 실행해 주세요.";
  }

  return null;
}

function getMissingMarketingLeadsTableMessage(error: { message: string } | null) {
  if (!error) {
    return null;
  }

  if (error.message.includes("public.marketing_leads")) {
    return "Supabase에 marketing_leads 테이블이 아직 없습니다. supabase/migrations/202606150001_marketing_leads.sql 을 실행해 주세요.";
  }

  return null;
}

export async function getAuthedSupabase(pathname = "/") {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(getLoginRedirectPath(pathname));
  }

  return { supabase, user };
}

export async function getDashboardData() {
  const { supabase, user } = await getAuthedSupabase("/dashboard");
  const [
    clientsResult,
    projectsResult,
    tasksResult,
    jobsResult,
    invoicesResult,
    billsResult,
    assetsResult,
    accountsResult,
    transactionsResult,
    leadsResult,
  ] = await Promise.all([
    supabase.from("clients").select("*").order("created_at"),
    supabase.from("projects").select("*, clients(company_name, name)").order("due_date"),
    supabase.from("tasks").select("*").order("due_date"),
    supabase.from("jobs").select("*, clients(company_name, name), projects(name, type)").order("due_date"),
    supabase
      .from("invoices")
      .select("*, clients(company_name, name, email, address), projects(name)")
      .order("due_date"),
    supabase.from("vendor_bills").select("*, vendors(name), projects(name, type)").order("due_date"),
    supabase.from("assets").select("*, projects(name, type)").eq("is_portfolio", true).order("created_at"),
    supabase.from("bank_accounts").select("*").order("created_at"),
    supabase.from("account_transactions").select("*").order("txn_date"),
    supabase.from("marketing_leads").select("*").order("created_at", {
      ascending: false,
    }),
  ]);

  return {
    user,
    clients: (clientsResult.data ?? []) as ClientRow[],
    projects: (projectsResult.data ?? []) as ProjectRow[],
    tasks: (tasksResult.data ?? []) as TaskRow[],
    jobs: (jobsResult.data ?? []) as JobRow[],
    invoices: (invoicesResult.data ?? []) as InvoiceRow[],
    bills: (billsResult.data ?? []) as VendorBillRow[],
    assets: (assetsResult.data ?? []) as AssetRow[],
    accounts: (accountsResult.data ?? []) as BankAccountRow[],
    transactions: (transactionsResult.data ?? []) as AccountTransactionRow[],
    leads: (leadsResult.data ?? []) as MarketingLeadRow[],
  };
}

export async function getLeadsPageData() {
  const { user, supabase } = await getAuthedSupabase("/leads");
  const [leadsResult, clientsResult] = await Promise.all([
    supabase
      .from("marketing_leads")
      .select("*, clients(company_name, name), jobs(name)")
      .order("created_at", { ascending: false }),
    supabase.from("clients").select("*").order("company_name"),
  ]);
  const setupError = getMissingMarketingLeadsTableMessage(leadsResult.error);

  if (!setupError) {
    throwIfSupabaseError(leadsResult.error, "Marketing leads 조회 실패");
  }

  throwIfSupabaseError(clientsResult.error, "Clients 조회 실패");

  return {
    user,
    leads: (leadsResult.data ?? []) as MarketingLeadRow[],
    clients: (clientsResult.data ?? []) as ClientRow[],
    setupError,
  };
}

export async function getOutreachPageData() {
  const { user, supabase } = await getAuthedSupabase("/outreach");
  const [proposalsResult, statsResult] = await Promise.all([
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
  const setupError = proposalsResult.error?.message.includes(
    "public.outreach_proposals",
  )
    ? "Supabase에 outreach_proposals 테이블이 아직 없습니다. supabase/migrations/202612220001_outreach_proposals.sql 을 실행해 주세요."
    : null;

  if (!setupError) {
    throwIfSupabaseError(proposalsResult.error, "제안 현황 조회 실패");
    throwIfSupabaseError(statsResult.error, "제안 기록 조회 실패");
  }

  const statsById = new Map(
    ((statsResult.data ?? []) as (OutreachStats & { proposal_id: string })[]).map(
      (stats) => [stats.proposal_id, stats],
    ),
  );
  const rows = (proposalsResult.data ?? []) as (OutreachProposalRow & {
    outreach_events: OutreachEventRow[];
    outreach_visits: OutreachVisitRow[];
  })[];

  return {
    user,
    items: rows.map(
      ({ outreach_events, outreach_visits, ...row }): OutreachItem => {
        const stats = { ...EMPTY_OUTREACH_STATS, ...statsById.get(row.id) };
        const reading = readVisits(
          outreach_visits,
          [
            stats.first_sent_at,
            stats.last_sent_at,
            ...outreach_events
              .filter((event) => event.kind === "sent")
              .map((event) => event.occurred_at),
          ].filter((at) => at !== null),
        );
        return {
          ...stats,
          ...toViewStats(reading),
          ...row,
          events: outreach_events,
          reading,
        };
      },
    ),
    setupError,
  };
}

export async function getClientsPageData() {
  const { user, supabase } = await getAuthedSupabase("/clients");
  const [clientsResult, jobsResult, invoicesResult, purchaseOrdersResult] =
    await Promise.all([
      supabase
        .from("clients")
        .select("*")
        .order("company_name", { ascending: true }),
      supabase.from("jobs").select("*").order("due_date", { ascending: false }),
      supabase
        .from("invoices")
        .select("*, invoice_items(*)")
        .order("issue_date", { ascending: false }),
      supabase.from("purchase_orders").select("*").order("order_date", {
        ascending: false,
      }),
    ]);

  return {
    user,
    clients: (clientsResult.data ?? []) as ClientRow[],
    jobs: (jobsResult.data ?? []) as JobRow[],
    invoices: (invoicesResult.data ?? []) as (InvoiceRow & {
      invoice_items: InvoiceItemRow[];
    })[],
    purchaseOrders: (purchaseOrdersResult.data ?? []) as PurchaseOrderRow[],
  };
}

export async function getJobsPageData() {
  const { user, supabase } = await getAuthedSupabase("/jobs");
  const [clientsResult, projectsResult, jobsResult] = await Promise.all([
    supabase.from("clients").select("*").order("company_name"),
    supabase.from("projects").select("*, clients(company_name, name)").order("name"),
    supabase
      .from("jobs")
      .select("*, clients(company_name, name), projects(name, type)")
      .order("due_date", { ascending: true }),
  ]);

  throwIfSupabaseError(clientsResult.error, "Clients 조회 실패");
  throwIfSupabaseError(projectsResult.error, "Project groups 조회 실패");
  const setupError = getMissingJobsTableMessage(jobsResult.error);

  if (!setupError) {
    throwIfSupabaseError(jobsResult.error, "Jobs 조회 실패");
  }

  return {
    user,
    clients: (clientsResult.data ?? []) as ClientRow[],
    projects: (projectsResult.data ?? []) as ProjectRow[],
    jobs: (jobsResult.data ?? []) as JobRow[],
    setupError,
  };
}

export async function getProjectsPageData() {
  const { user, supabase } = await getAuthedSupabase("/projects");
  const [clientsResult, projectsResult] = await Promise.all([
    supabase.from("clients").select("*").order("company_name"),
    supabase
      .from("projects")
      .select("*, clients(company_name, name), tasks(id, status), invoices(total, paid_amount, status), vendor_bills(amount, status)")
      .order("due_date", { ascending: true }),
  ]);

  return {
    user,
    clients: (clientsResult.data ?? []) as ClientRow[],
    projects: (projectsResult.data ?? []) as (ProjectRow & {
      tasks: TaskRow[];
      invoices: InvoiceRow[];
      vendor_bills: VendorBillRow[];
    })[],
  };
}

export async function getProjectDetailData(id: string) {
  const { user, supabase } = await getAuthedSupabase(`/projects/${id}`);
  const [
    projectResult,
    clientsResult,
    vendorsResult,
    tasksResult,
    workOrdersResult,
    proofsResult,
    assetsResult,
    invoicesResult,
    billsResult,
    purchaseOrdersResult,
  ] = await Promise.all([
    supabase.from("projects").select("*, clients(company_name, name)").eq("id", id).single(),
    supabase.from("clients").select("*").order("company_name"),
    supabase.from("vendors").select("*").order("name"),
    supabase.from("tasks").select("*").eq("project_id", id).order("sort_order"),
    supabase.from("work_orders").select("*").eq("project_id", id).order("created_at"),
    supabase.from("proof_versions").select("*").order("version"),
    supabase.from("assets").select("*").eq("project_id", id).order("created_at"),
    supabase.from("invoices").select("*, invoice_items(*)").eq("project_id", id).order("issue_date"),
    supabase.from("vendor_bills").select("*, vendors(name)").eq("project_id", id).order("received_date"),
    supabase.from("purchase_orders").select("*, vendors(name)").eq("project_id", id).order("order_date"),
  ]);

  if (!projectResult.data) {
    redirect("/projects");
  }

  return {
    user,
    project: projectResult.data as ProjectRow,
    clients: (clientsResult.data ?? []) as ClientRow[],
    vendors: (vendorsResult.data ?? []) as VendorRow[],
    tasks: (tasksResult.data ?? []) as TaskRow[],
    workOrders: (workOrdersResult.data ?? []) as WorkOrderRow[],
    proofs: (proofsResult.data ?? []) as ProofVersionRow[],
    assets: (assetsResult.data ?? []) as AssetRow[],
    invoices: (invoicesResult.data ?? []) as (InvoiceRow & { invoice_items: InvoiceItemRow[] })[],
    bills: (billsResult.data ?? []) as VendorBillRow[],
    purchaseOrders: ((purchaseOrdersResult.data ?? []) as PurchaseOrderRow[]).filter(
      (order) => !isPurchaseOrderDeleted(order),
    ),
  };
}

export async function getInvoicesPageData() {
  const { user, supabase } = await getAuthedSupabase("/invoices");
  const [
    clientsResult,
    projectsResult,
    purchaseOrdersResult,
    invoicesResult,
    accountsResult,
  ] = await Promise.all([
    supabase.from("clients").select("*").order("company_name"),
    supabase.from("projects").select("*, clients(company_name, name)").order("name"),
    supabase
      .from("purchase_orders")
      .select("*, vendors(name), projects(name, type)")
      .order("order_date", { ascending: false }),
    supabase
      .from("invoices")
      .select("*, clients(company_name, name, email, address), projects(name), invoice_items(*)")
      .order("issue_date", { ascending: false }),
    supabase.from("bank_accounts").select("*").order("created_at"),
  ]);

  return {
    user,
    clients: (clientsResult.data ?? []) as ClientRow[],
    projects: (projectsResult.data ?? []) as ProjectRow[],
    purchaseOrders: ((purchaseOrdersResult.data ?? []) as PurchaseOrderRow[]).filter(
      (order) => !isPurchaseOrderDeleted(order),
    ),
    invoices: (invoicesResult.data ?? []) as (InvoiceRow & { invoice_items: InvoiceItemRow[] })[],
    accounts: (accountsResult.data ?? []) as BankAccountRow[],
  };
}

function getMissingEstimatesTableMessage(error: { message: string } | null) {
  if (!error) {
    return null;
  }

  if (error.message.includes("estimates") || error.message.includes("estimate_items")) {
    return "Supabase에 estimates 테이블이 아직 없습니다. supabase/migrations/202611020001_estimates.sql 을 실행해 주세요.";
  }

  return error.message;
}

export async function getEstimatesPageData() {
  const { user, supabase } = await getAuthedSupabase("/estimates");
  const [clientsResult, jobsResult, estimatesResult] = await Promise.all([
    supabase.from("clients").select("*").order("company_name"),
    supabase
      .from("jobs")
      .select("id, client_id, name, status")
      .order("created_at", { ascending: false }),
    supabase
      .from("estimates")
      .select(
        "*, clients(company_name, name, email, address), jobs(name), estimate_items(*)",
      )
      .order("issue_date", { ascending: false })
      .order("estimate_number", { ascending: false }),
  ]);

  throwIfSupabaseError(clientsResult.error, "고객 조회 실패");

  return {
    user,
    clients: (clientsResult.data ?? []) as ClientRow[],
    jobs: (jobsResult.data ?? []) as Pick<
      JobRow,
      "id" | "client_id" | "name" | "status"
    >[],
    estimates: (estimatesResult.data ?? []) as (EstimateRow & {
      estimate_items: EstimateItemRow[];
    })[],
    schemaError: getMissingEstimatesTableMessage(estimatesResult.error),
  };
}

export async function getPurchasingPageData() {
  const { user, supabase } = await getAuthedSupabase("/purchasing");
  const [
    clientsResult,
    vendorsResult,
    projectsResult,
    jobsResult,
    ordersResult,
    billsResult,
    accountsResult,
  ] =
    await Promise.all([
    supabase.from("clients").select("*").order("company_name"),
    supabase.from("vendors").select("*").order("name"),
    supabase.from("projects").select("*, clients(company_name, name)").order("name"),
    supabase.from("jobs").select("*, clients(company_name, name), projects(name, type)").order("name"),
    supabase.from("purchase_orders").select("*, vendors(name), projects(name, type)").order("order_date", { ascending: false }),
    supabase.from("vendor_bills").select("*, vendors(name), projects(name, type)").order("received_date", { ascending: false }),
    supabase.from("bank_accounts").select("*").order("created_at", { ascending: true }),
  ]);

  const jobsSetupError = getMissingJobsTableMessage(jobsResult.error);

  if (!jobsSetupError) {
    throwIfSupabaseError(jobsResult.error, "Jobs 조회 실패");
  }

  return {
    user,
    clients: (clientsResult.data ?? []) as ClientRow[],
    vendors: (vendorsResult.data ?? []) as VendorRow[],
    projects: (projectsResult.data ?? []) as ProjectRow[],
    jobs: (jobsResult.data ?? []) as JobRow[],
    jobsSetupError,
    purchaseOrders: ((ordersResult.data ?? []) as PurchaseOrderRow[]).filter(
      (order) => !isPurchaseOrderDeleted(order),
    ),
    bills: (billsResult.data ?? []) as VendorBillRow[],
    accounts: (accountsResult.data ?? []) as BankAccountRow[],
  };
}

export async function getVendorsPageData() {
  const { user, supabase } = await getAuthedSupabase("/vendors");
  const { data } = await supabase
    .from("vendors")
    .select("*, purchase_orders(id, amount), vendor_bills(id, amount, status)")
    .order("name", { ascending: true });

  return {
    user,
    vendors: (data ?? []) as (VendorRow & {
      purchase_orders: PurchaseOrderRow[];
      vendor_bills: VendorBillRow[];
    })[],
  };
}

function getMissingAccountingTableMessage(
  errors: ({ message: string } | null)[],
) {
  const missing = errors.find(
    (error) =>
      error &&
      (error.message.includes("public.bank_accounts") ||
        error.message.includes("public.account_transactions")),
  );

  if (missing) {
    return "Supabase에 어카운팅 테이블이 아직 없습니다. supabase/migrations/202606090001_accounting.sql 을 실행해 주세요.";
  }

  return null;
}

export async function getAccountingPageData() {
  const { user, supabase } = await getAuthedSupabase("/accounting");
  const [
    accountsResult,
    transactionsResult,
    clientsResult,
    vendorsResult,
    invoicesResult,
    billsResult,
  ] = await Promise.all([
    supabase
      .from("bank_accounts")
      .select("*")
      .order("created_at", { ascending: true }),
    supabase
      .from("account_transactions")
      .select(
        "*, clients(company_name, name), vendors(name), bank_accounts(name, institution)",
      )
      .order("txn_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("clients").select("*").order("company_name"),
    supabase.from("vendors").select("*").order("name"),
    supabase
      .from("invoices")
      .select("id, invoice_number, total, status, clients(company_name, name)")
      .order("issue_date", { ascending: false }),
    supabase
      .from("vendor_bills")
      .select("id, bill_number, amount, status, vendors(name)")
      .order("received_date", { ascending: false }),
  ]);

  const setupError = getMissingAccountingTableMessage([
    accountsResult.error,
    transactionsResult.error,
  ]);

  if (!setupError) {
    throwIfSupabaseError(accountsResult.error, "Bank accounts 조회 실패");
    throwIfSupabaseError(transactionsResult.error, "Transactions 조회 실패");
  }

  return {
    user,
    setupError,
    accounts: (accountsResult.data ?? []) as BankAccountRow[],
    transactions: (transactionsResult.data ?? []) as AccountTransactionRow[],
    clients: (clientsResult.data ?? []) as ClientRow[],
    vendors: (vendorsResult.data ?? []) as VendorRow[],
    invoices: (invoicesResult.data ?? []) as unknown as (Pick<
      InvoiceRow,
      "id" | "invoice_number" | "total" | "status"
    > & { clients: Pick<ClientRow, "company_name" | "name"> | null })[],
    bills: (billsResult.data ?? []) as unknown as (Pick<
      VendorBillRow,
      "id" | "bill_number" | "amount" | "status"
    > & { vendors: Pick<VendorRow, "name"> | null })[],
  };
}

export async function getPortfolioPageData() {
  const { user, supabase } = await getAuthedSupabase("/portfolio");
  const [projectsResult, assetsResult] = await Promise.all([
    supabase.from("projects").select("*, clients(company_name, name)").order("name"),
    supabase.from("assets").select("*, projects(name, type)").eq("is_portfolio", true).order("created_at", { ascending: false }),
  ]);

  return {
    user,
    projects: (projectsResult.data ?? []) as ProjectRow[],
    assets: (assetsResult.data ?? []) as AssetRow[],
  };
}
