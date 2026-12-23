-- Outbound website proposals: one row per firm, plus an append-only event log.
-- The stage is derived from events. People only set the outcome.

create table if not exists public.outreach_proposals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  code text not null unique,
  slug text unique,
  firm_name text not null,
  contact_name text,
  email text,
  website text,
  trade text,
  city text,
  batch integer,
  outcome text check (outcome in ('won', 'lost', 'on_hold')),
  outcome_at timestamptz,
  page_down_at timestamptz,
  memo text,
  converted_client_id uuid references public.clients(id) on delete set null,
  converted_job_id uuid references public.jobs(id) on delete set null
);

create table if not exists public.outreach_events (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.outreach_proposals(id) on delete cascade,
  kind text not null check (kind in ('sent', 'reply', 'auto_reply', 'bounce', 'view')),
  occurred_at timestamptz not null default now(),
  -- Gmail message id or hourly view bucket. Makes repeated deliveries harmless.
  source_id text not null unique,
  page text,
  snippet text,
  declined boolean not null default false
);

create index if not exists outreach_events_proposal_idx
on public.outreach_events(proposal_id, occurred_at desc);

-- Visits before the first email are our own previews, so they are not counted.
create or replace view public.outreach_proposal_stats
with (security_invoker = on) as
with sent as (
  select proposal_id,
    min(occurred_at) as first_sent_at,
    max(occurred_at) as last_sent_at,
    count(*)::integer as sent_count
  from public.outreach_events where kind = 'sent' group by proposal_id
)
select p.id as proposal_id,
  s.first_sent_at,
  s.last_sent_at,
  coalesce(s.sent_count, 0) as sent_count,
  max(e.occurred_at) filter (where e.kind = 'reply') as last_reply_at,
  max(e.occurred_at) filter (where e.kind = 'bounce') as last_bounce_at,
  coalesce((array_agg(e.declined order by e.occurred_at desc) filter (where e.kind = 'reply'))[1], false) as declined,
  max(e.occurred_at) filter (where e.kind = 'view' and e.occurred_at >= s.first_sent_at) as last_view_at,
  (count(*) filter (where e.kind = 'view' and e.page = 'proposal' and e.occurred_at >= s.first_sent_at))::integer as view_count,
  coalesce(array_agg(distinct e.page) filter (where e.kind = 'view' and e.page <> 'proposal' and e.occurred_at >= s.first_sent_at), '{}') as viewed_designs
from public.outreach_proposals p
left join sent s on s.proposal_id = p.id
left join public.outreach_events e on e.proposal_id = p.id
group by p.id, s.first_sent_at, s.last_sent_at, s.sent_count;

alter table public.outreach_proposals enable row level security;
alter table public.outreach_events enable row level security;

drop policy if exists "authenticated staff full access" on public.outreach_proposals;
create policy "authenticated staff full access" on public.outreach_proposals
for all to authenticated using (true) with check (true);

drop policy if exists "authenticated staff read" on public.outreach_events;
create policy "authenticated staff read" on public.outreach_events
for select to authenticated using (true);

revoke all on public.outreach_proposals, public.outreach_events, public.outreach_proposal_stats from anon;
grant select, insert, update, delete on public.outreach_proposals to authenticated, service_role;
grant select on public.outreach_events to authenticated;
grant select, insert, update, delete on public.outreach_events to service_role;
grant select on public.outreach_proposal_stats to authenticated, service_role;

notify pgrst, 'reload schema';
