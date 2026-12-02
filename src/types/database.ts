import type { AccountTransactionType } from "@/lib/accounting";
import type { PaymentTerms } from "@/lib/format";
import type { ProjectType } from "@/lib/project-rules";
import type {
  EstimateStatus,
  InvoiceStatus,
  MarketingLeadStatus,
  ProjectStatus,
  TaskStatus,
} from "@/types/erp";

export type ClientRow = {
  id: string;
  name: string;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  memo: string | null;
  created_at: string;
  updated_at: string;
};

export type MarketingLeadRow = {
  id: string;
  created_at: string;
  status: MarketingLeadStatus;
  name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  service: string;
  message: string;
  language: string | null;
  landing_path: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  fbclid: string | null;
  lead_event_id: string | null;
  converted_client_id: string | null;
  converted_job_id: string | null;
  lost_reason: string | null;
  memo: string | null;
  clients?: Pick<ClientRow, "company_name" | "name"> | null;
  jobs?: Pick<JobRow, "name"> | null;
};

export type VendorRow = {
  id: string;
  name: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  specialty: string | null;
  memo: string | null;
  created_at: string;
};

export type ProjectRow = {
  id: string;
  client_id: string;
  name: string;
  type: ProjectType;
  status: ProjectStatus;
  start_date: string | null;
  due_date: string | null;
  description: string | null;
  quote_amount: string | number;
  created_at: string;
  updated_at: string;
  clients?: Pick<ClientRow, "company_name" | "name"> | null;
};

export type JobRow = {
  id: string;
  client_id: string;
  project_id: string | null;
  name: string;
  type: ProjectType;
  status: ProjectStatus;
  start_date: string | null;
  due_date: string | null;
  description: string | null;
  quote_amount: string | number;
  created_at: string;
  updated_at: string;
  clients?: Pick<ClientRow, "company_name" | "name"> | null;
  projects?: Pick<ProjectRow, "name" | "type"> | null;
};

export type TaskRow = {
  id: string;
  project_id: string;
  title: string;
  assignee: string | null;
  status: TaskStatus;
  due_date: string | null;
  sort_order: number;
  created_at: string;
};

export type WorkOrderRow = {
  id: string;
  project_id: string;
  spec: string | null;
  requirements: string | null;
  included_revisions: number;
  created_at: string;
};

export type ProofVersionRow = {
  id: string;
  work_order_id: string;
  version: number;
  file_url: string | null;
  client_approved: boolean;
  approved_at: string | null;
  is_extra_revision: boolean;
  memo: string | null;
  created_at: string;
};

export type AssetRow = {
  id: string;
  project_id: string;
  work_order_id: string | null;
  kind: "result_photo" | "final_file" | "drive_link";
  title: string;
  storage_url: string | null;
  external_url: string | null;
  thumbnail_url: string | null;
  is_portfolio: boolean;
  memo: string | null;
  created_at: string;
  projects?: Pick<ProjectRow, "name" | "type"> | null;
};

export type InvoiceRow = {
  id: string;
  project_id: string | null;
  client_id: string;
  invoice_number: string;
  issue_date: string;
  terms: PaymentTerms;
  due_date: string;
  status: InvoiceStatus;
  subtotal: string | number;
  discount_type?: "percent" | "amount" | null;
  discount_value?: string | number;
  discount?: string | number;
  tax: string | number;
  total: string | number;
  paid_amount: string | number;
  paid_date: string | null;
  stripe_checkout_session_id: string | null;
  stripe_checkout_url: string | null;
  stripe_payment_intent_id: string | null;
  stripe_payment_status: string | null;
  created_at: string;
  clients?: Pick<ClientRow, "company_name" | "name" | "email" | "address"> | null;
  projects?: Pick<ProjectRow, "name"> | null;
};

export type InvoiceItemRow = {
  id: string;
  invoice_id: string;
  purchase_order_id: string | null;
  job_id: string | null;
  description: string;
  quantity: string | number;
  unit_price: string | number;
  amount: string | number;
  is_taxable: boolean;
  tax_rate: string | number;
};

export type EstimateRow = {
  id: string;
  client_id: string;
  job_id: string | null;
  estimate_number: string;
  issue_date: string;
  valid_until: string | null;
  status: EstimateStatus;
  subtotal: string | number;
  tax: string | number;
  total: string | number;
  notes: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
  clients?: Pick<ClientRow, "company_name" | "name" | "email" | "address"> | null;
  jobs?: Pick<JobRow, "name"> | null;
};

export type EstimateItemRow = {
  id: string;
  estimate_id: string;
  position: number;
  description: string;
  quantity: string | number;
  unit_price: string | number;
  amount: string | number;
  is_taxable: boolean;
  tax_rate: string | number;
};

export type PurchaseOrderRow = {
  id: string;
  project_id: string | null;
  vendor_id: string;
  po_number: string;
  order_date: string;
  expected_date: string | null;
  spec: string | null;
  amount: string | number;
  status: "ordered" | "producing" | "received" | "canceled";
  created_at: string;
  vendors?: Pick<VendorRow, "name"> | null;
  projects?: Pick<ProjectRow, "name" | "type"> | null;
};

export type BankAccountRow = {
  id: string;
  name: string;
  institution: string | null;
  account_type: "checking" | "savings" | "credit_card" | "cash";
  last4: string | null;
  starting_balance: string | number;
  opened_date: string | null;
  is_active: boolean;
  memo: string | null;
  created_at: string;
  updated_at: string;
};

export type AccountTransactionRow = {
  id: string;
  bank_account_id: string;
  txn_date: string;
  type: AccountTransactionType;
  amount: string | number;
  payee: string | null;
  category: string | null;
  payment_method: string | null;
  description: string | null;
  memo: string | null;
  client_id: string | null;
  vendor_id: string | null;
  invoice_id: string | null;
  vendor_bill_id: string | null;
  created_at: string;
  updated_at: string;
  clients?: Pick<ClientRow, "company_name" | "name"> | null;
  vendors?: Pick<VendorRow, "name"> | null;
  bank_accounts?: Pick<BankAccountRow, "name" | "institution"> | null;
};

export type VendorBillRow = {
  id: string;
  project_id: string | null;
  vendor_id: string;
  purchase_order_id: string | null;
  bill_number: string | null;
  description: string | null;
  received_date: string;
  due_date: string | null;
  amount: string | number;
  status: "received" | "paid";
  paid_date: string | null;
  file_url: string | null;
  created_at: string;
  vendors?: Pick<VendorRow, "name"> | null;
  projects?: Pick<ProjectRow, "name" | "type"> | null;
};
