-- A round's closing date and time, optional and for display only: the order page shows it
-- on the round's card. Nothing closes a round automatically; the admin still closes it by
-- hand. Empty (null) = no date shown, which is every round until one is set.
-- Customers already read order_lists through lists_public_read, so no new grants.
-- Safe to run twice.
alter table public.order_lists
  add column if not exists closes_at timestamptz;
