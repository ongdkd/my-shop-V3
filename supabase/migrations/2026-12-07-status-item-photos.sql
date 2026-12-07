-- Status page (รอชำระเงิน): each order line also carries its product's photo and
-- name, so the page can show the picture and the chosen option as a tag, like the
-- shop's order summary. The photo is the option's own when it has one. Run once in
-- the Supabase SQL Editor; the page works without it (no photos, no tags).
create or replace function public.customer_orders(p_name text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v text := public.norm_customer(p_name);
begin
  if length(v) < 2 then
    return jsonb_build_object('orders', '[]'::jsonb, 'payments', '[]'::jsonb, 'legacy', '[]'::jsonb, 'deliveries', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'listOpen', lower(btrim(l.status)) = 'open', 'listId', o.list_id, 'listName', l.name, 'product', o.product, 'qty', o.qty,
        'payType', o.pay_type, 'total', o.total, 'totalFull', o.total_full,
        'status', o.status, 'shippedAt', o.shipped_at, 'tracking', o.tracking,
        'createdAt', o.created_at, 'deliveryId', case when d.sent_at is not null then o.delivery_id end,
        'courier', o.courier,
        'productName', p.name, 'image', p.image)
        order by o.created_at desc)
      from public.orders o join public.order_lists l on l.id = o.list_id
      left join public.deliveries d on d.id = o.delivery_id
      -- the listing it came from: "Name" or "Name (Option)" (longest name wins)
      left join lateral (
        select pr.name,
               coalesce(nullif((select btrim(x->>'image') from jsonb_array_elements(coalesce(pr.option_details, '[]'::jsonb)) x
                                where o.product = pr.name || ' (' || btrim(x->>'name') || ')' limit 1), ''),
                        pr.image) as image
        from public.products pr
        where pr.list_id = o.list_id
          and (o.product = pr.name or left(o.product, length(pr.name) + 2) = pr.name || ' (')
        order by length(pr.name) desc limit 1) p on true
      where public.norm_customer(o.customer) = v), '[]'::jsonb),
    'deliveries', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'fee', d.fee, 'createdAt', d.sent_at,
                         'courier', d.courier, 'tracking', d.tracking,
                         'ishipStatus', d.iship_status_text, 'ishipStatusAt', d.iship_status_at,
                         'holdAt', d.hold_at, 'paidMarkAt', d.paid_mark_at,
                         'deliveredAt', d.delivered_at)
                       order by d.sent_at desc)
      from public.deliveries d where d.customer = v and d.sent_at is not null), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'listId', p.list_id, 'deliveryId', p.delivery_id, 'kind', p.kind, 'amount', p.amount,
        'paidAt', p.paid_at, 'createdAt', p.created_at, 'hasAddress', p.address <> '') order by p.created_at desc)
      from public.payments p
      where public.norm_customer(p.customer) = v), '[]'::jsonb),
    'legacy', coalesce((
      select jsonb_agg(jsonb_build_object(
        'round', g.round, 'product', g.product, 'qty', g.qty, 'pay', g.pay,
        'status', g.status, 'tracking', g.tracking, 'note', g.note) order by g.sort)
      from public.legacy_orders g
      where v = any (select public.norm_customer(x) from regexp_split_to_table(g.customer, '[\s,]+') x)), '[]'::jsonb));
end $$;
revoke all on function public.customer_orders(text) from public;
grant execute on function public.customer_orders(text) to anon, authenticated;
