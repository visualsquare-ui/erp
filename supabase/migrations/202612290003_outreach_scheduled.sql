-- When an approved email is already scheduled in Gmail, so it is never scheduled twice.
-- Run this before the ERP release that reads it.
alter table public.outreach_approvals
  add column if not exists scheduled_for timestamptz;

notify pgrst, 'reload schema';
