-- Invoice-level discount, entered as a percent or a fixed dollar amount.
-- discount_value keeps what was typed (e.g. 10 for 10%, or 50 for $50);
-- discount keeps the resulting dollar amount taken off the subtotal.
-- total = subtotal - discount + tax (tax is calculated on the discounted amount).

alter table public.invoices
  add column if not exists discount_type text,
  add column if not exists discount_value numeric(12, 2) not null default 0,
  add column if not exists discount numeric(12, 2) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'invoices_discount_type_check'
  ) then
    alter table public.invoices
      add constraint invoices_discount_type_check
      check (discount_type is null or discount_type in ('percent', 'amount'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'invoices_discount_check'
  ) then
    alter table public.invoices
      add constraint invoices_discount_check
      check (discount_value >= 0 and discount >= 0);
  end if;
end $$;

notify pgrst, 'reload schema';
