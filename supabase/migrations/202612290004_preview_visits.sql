-- When a website preview made as a gift (not a sales proposal) was opened.
-- Written by visualsquare-site src/app/api/preview-visit. Only the time is kept:
-- no IP address, device, page or browser id. Separate from outreach_* on purpose.
create table if not exists public.preview_visits (
  id bigint generated always as identity primary key,
  preview text not null check (preview in ('stfrancisnyc')),
  opened_at timestamptz not null default now()
);

create index if not exists preview_visits_preview_idx
on public.preview_visits(preview, opened_at desc);

alter table public.preview_visits enable row level security;

drop policy if exists "authenticated staff read" on public.preview_visits;
create policy "authenticated staff read" on public.preview_visits
for select to authenticated using (true);

revoke all on public.preview_visits from anon, authenticated;
grant select on public.preview_visits to authenticated;
grant select, insert, update, delete on public.preview_visits to service_role;

notify pgrst, 'reload schema';
