-- ── 2026-12-14: packing mode (รอจัดส่ง → 📦 แพ็คของ) ──
-- deliveries.packed: how many pieces of each bill item are already in the box, { "<order id>": n }.
-- delivery_extras: stock items put in the box that are not on the bill (freebies, swaps).
-- An extra comes off the warehouse count as soon as it is packed and goes back when removed.
-- Run once in the Supabase SQL Editor. Safe to run again.
alter table public.deliveries add column if not exists packed jsonb not null default '{}'::jsonb;

create table if not exists public.delivery_extras (
  id            uuid primary key default gen_random_uuid(),
  delivery_id   uuid not null references public.deliveries(id) on delete cascade,
  stock_item_id uuid references public.stock_items(id) on delete set null,
  name          text not null default '',
  code          text not null default '',
  qty           integer not null check (qty > 0 and qty <= 999),
  created_at    timestamptz not null default now()
);
create index if not exists delivery_extras_delivery_idx on public.delivery_extras (delivery_id);
alter table public.delivery_extras enable row level security;
drop policy if exists delivery_extras_admin_all on public.delivery_extras;
create policy delivery_extras_admin_all on public.delivery_extras
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- The shelf count follows: packed → off the shelf (not below 0), removed → back.
-- Unlimited items (stock null) have no number to change.
create or replace function public.delivery_extras_move_stock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.stock_item_id is not null then
    update public.stock_items set stock = stock + old.qty where id = old.stock_item_id and stock is not null;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.stock_item_id is not null then
    update public.stock_items set stock = greatest(stock - new.qty, 0) where id = new.stock_item_id and stock is not null;
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.delivery_extras_move_stock() from public, anon, authenticated;
drop trigger if exists delivery_extras_move_stock on public.delivery_extras;
create trigger delivery_extras_move_stock after insert or update of qty, stock_item_id or delete on public.delivery_extras
  for each row execute function public.delivery_extras_move_stock();
