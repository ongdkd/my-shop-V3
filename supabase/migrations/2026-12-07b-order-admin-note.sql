-- Admin's own note on an order (e.g. "ส่งไปรษณีย์ใหม่ เพราะตีกลับ"). Shown only in
-- admin: orders are admin-only (RLS) and customer_orders() lists its fields by
-- name, so customers never see it. One checkout / bill saves the same note on
-- each of its rows.
alter table public.orders add column if not exists admin_note text not null default '';
