-- Two separate approvals before a proposal goes out: the designs, then each email.
-- Also one list of firms that must not be contacted by mail, phone or post.
-- Run this before the ERP release that reads it. Nothing here sends or schedules mail.

-- Designs uploaded for review before the proposal page exists: the folders of A, B and C.
alter table public.outreach_proposals
  add column if not exists review_designs text[],
  add column if not exists review_uploaded_at timestamptz;

create table if not exists public.outreach_approvals (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.outreach_proposals(id) on delete cascade,
  kind text not null check (kind in ('design', 'first', 'second_a', 'second_b')),
  decision text not null default 'approved' check (decision in ('approved', 'changes')),
  note text,
  -- The address that was approved. A new address needs a new approval.
  to_email text,
  decided_by text not null,
  decided_at timestamptz not null default now(),
  unique (proposal_id, kind),
  check (decision = 'approved' or kind = 'design')
);

create table if not exists public.outreach_blocks (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid references public.outreach_proposals(id) on delete set null,
  firm_name text not null,
  -- Kept here too, so the block also covers the same firm registered again.
  email text,
  website text,
  reason text,
  created_by text not null,
  created_at timestamptz not null default now(),
  released_by text,
  released_at timestamptz
);

create unique index if not exists outreach_blocks_active_idx
on public.outreach_blocks(proposal_id) where released_at is null;

alter table public.outreach_approvals enable row level security;
alter table public.outreach_blocks enable row level security;

drop policy if exists "authenticated staff full access" on public.outreach_approvals;
create policy "authenticated staff full access" on public.outreach_approvals
for all to authenticated using (true) with check (true);

drop policy if exists "authenticated staff full access" on public.outreach_blocks;
create policy "authenticated staff full access" on public.outreach_blocks
for all to authenticated using (true) with check (true);

revoke all on public.outreach_approvals, public.outreach_blocks from anon, authenticated;
grant select, insert, update, delete on public.outreach_approvals to authenticated, service_role;
-- A block is released, never deleted, so its history stays.
grant select, insert, update on public.outreach_blocks to authenticated, service_role;

notify pgrst, 'reload schema';
