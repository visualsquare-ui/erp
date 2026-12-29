-- The day a printed proposal went out by post. Staff mail it by hand, so staff set it.
alter table public.outreach_proposals
  add column if not exists mailed_on date;
