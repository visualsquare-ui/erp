-- What the firm's current website is made with, such as Wix or Squarespace.
-- Read from marks the service itself leaves in the page, and sent by the registration tool.
-- 'unknown' means the page opened but carries no such mark. Empty means not checked.
-- Run this before the ERP release that saves it.
alter table public.outreach_proposals
  add column if not exists site_builder text
  constraint outreach_proposals_site_builder_check check (length(site_builder) between 1 and 40);

notify pgrst, 'reload schema';
