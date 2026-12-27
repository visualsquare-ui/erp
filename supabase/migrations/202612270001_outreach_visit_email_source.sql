-- Tells visits that came from the proposal email (?source=email) from other visits.
-- Existing rows stay as they are. Run this before the ERP release that accepts it.
alter table public.outreach_visits
  drop constraint if exists outreach_visits_via_check;
alter table public.outreach_visits
  add constraint outreach_visits_via_check check (via in ('letter', 'email'));
