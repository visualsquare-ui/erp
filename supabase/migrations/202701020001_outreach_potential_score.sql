-- How promising the owner thinks a firm is, from 1 to 10. Empty means not scored yet.
-- Set by hand only. It has nothing to do with the interest worked out from visits.
-- Run this before the ERP release that saves it.
alter table public.outreach_proposals
  add column if not exists potential_score smallint
  constraint outreach_proposals_potential_score_check check (potential_score between 1 and 10);

notify pgrst, 'reload schema';
