-- ตั้งค่าร้าน (shop settings) — run once in the Supabase SQL Editor.
-- The record is app_settings 'shop' = { info, theme, order, status, payment, season, faye }.
-- Empty = today's site (the defaults live in js/api.js SHOP_RULES), so running this
-- changes nothing anyone sees. Writes stay admin-only (app_settings RLS + is_admin()).

insert into public.app_settings(key, value) values ('shop', '{}'::jsonb)
on conflict (key) do nothing;

-- Customers' pages read the shop's public settings here: only the listed sections of
-- 'shop', never another app_settings key, and never the private fields (faye.note is
-- the personality note faye-chat reads server-side).
create or replace function public.public_shop_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_strip_nulls(jsonb_build_object(
      'info', value->'info', 'theme', value->'theme', 'order', value->'order',
      'status', value->'status', 'payment', value->'payment', 'season', value->'season',
      'faye', (value->'faye') - 'note'))
    from public.app_settings where key = 'shop'), '{}'::jsonb);
$$;
revoke all on function public.public_shop_settings() from public;
grant execute on function public.public_shop_settings() to anon, authenticated;

-- Admin: save one section (p_value null = back to the defaults). One statement, so two
-- admins saving different cards at once don't undo each other.
create or replace function public.admin_save_shop_section(p_section text, p_value jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'สำหรับแอดมินเท่านั้น'; end if;
  if p_section not in ('info','theme','order','status','payment','season','faye') then
    raise exception 'unknown section %', p_section;
  end if;
  if p_value is not null and jsonb_typeof(p_value) <> 'object' then raise exception 'section must be an object'; end if;
  insert into public.app_settings(key, value) values ('shop', '{}'::jsonb) on conflict (key) do nothing;
  update public.app_settings
     set value = case when p_value is null then value - p_section
                      else value || jsonb_build_object(p_section, p_value) end,
         updated_at = now()
   where key = 'shop';
end $$;
revoke all on function public.admin_save_shop_section(text, jsonb) from public;
grant execute on function public.admin_save_shop_section(text, jsonb) to authenticated;
