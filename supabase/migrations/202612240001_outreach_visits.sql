-- How long and how far a firm looked at its proposal: one row per page load.
-- The page reports again while it is open, so a row grows until the visitor leaves.
-- No IP address, name or email is stored.

create table if not exists public.outreach_visits (
  -- Random id made by the page for this one load.
  id uuid primary key,
  proposal_id uuid not null references public.outreach_proposals(id) on delete cascade,
  page text not null check (page in ('proposal', 'a', 'b', 'c')),
  -- Page inside a design, such as 'about'. Empty for the first page.
  path text not null default '' check (length(path) <= 120),
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Null means the visit was recorded before details were measured.
  active_seconds integer check (active_seconds >= 0),
  scroll_pct smallint check (scroll_pct between 0 and 100),
  saw_price boolean not null default false,
  clicks text[] not null default '{}',
  device text check (device in ('phone', 'tablet', 'computer')),
  via text check (via in ('letter')),
  -- Random id kept in the visitor's browser, different for every proposal.
  browser uuid
);

create index if not exists outreach_visits_proposal_idx
on public.outreach_visits(proposal_id, started_at desc);

alter table public.outreach_visits enable row level security;

drop policy if exists "authenticated staff read" on public.outreach_visits;
create policy "authenticated staff read" on public.outreach_visits
for select to authenticated using (true);

revoke all on public.outreach_visits from anon, authenticated;
grant select on public.outreach_visits to authenticated;
grant select, insert, update, delete on public.outreach_visits to service_role;

-- Called by the public view route. A report can only raise its own row, never past
-- the time that has really gone by, and a firm gets at most 300 new rows a day.
create or replace function public.record_outreach_visit(
  p_id uuid,
  p_slug text,
  p_page text,
  p_path text default '',
  p_active_seconds integer default null,
  p_scroll_pct integer default null,
  p_saw_price boolean default false,
  p_clicks text[] default '{}',
  p_device text default null,
  p_via text default null,
  p_browser uuid default null
) returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.outreach_visits as v (
    id, proposal_id, page, path, started_at, active_seconds, scroll_pct,
    saw_price, clicks, device, via, browser
  )
  select p_id, p.id, p_page, p_path,
    -- The first report arrives a few seconds after the page was opened.
    now() - make_interval(secs => least(coalesce(p_active_seconds, 0), 60)),
    least(p_active_seconds, 60), p_scroll_pct, p_saw_price, p_clicks,
    p_device, p_via, p_browser
  from public.outreach_proposals p
  where p.slug = p_slug
    and (
      exists (select 1 from public.outreach_visits x where x.id = p_id)
      or (
        select count(*) from public.outreach_visits x
        where x.proposal_id = p.id and x.started_at > now() - interval '1 day'
      ) < 300
    )
  on conflict (id) do update set
    last_seen_at = now(),
    active_seconds = greatest(
      v.active_seconds,
      least(p_active_seconds, ceil(extract(epoch from now() - v.started_at))::integer)
    ),
    scroll_pct = greatest(v.scroll_pct, excluded.scroll_pct),
    saw_price = v.saw_price or excluded.saw_price,
    clicks = array(select distinct unnest(v.clicks || excluded.clicks) order by 1)
  where v.proposal_id = excluded.proposal_id
    and v.page = excluded.page
    and v.started_at > now() - interval '1 day';
$$;

revoke all on function public.record_outreach_visit(
  uuid, text, text, text, integer, integer, boolean, text[], text, text, uuid
) from public, anon, authenticated;
grant execute on function public.record_outreach_visit(
  uuid, text, text, text, integer, integer, boolean, text[], text, text, uuid
) to service_role;

-- Visits recorded so far. Safe to run again after the new route is live.
insert into public.outreach_visits (id, proposal_id, page, started_at, last_seen_at)
select id, proposal_id, page, occurred_at, occurred_at
from public.outreach_events
where kind = 'view' and page in ('proposal', 'a', 'b', 'c')
on conflict (id) do nothing;

notify pgrst, 'reload schema';
