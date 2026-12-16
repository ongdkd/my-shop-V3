-- ตั้งค่าร้าน → หน้าสั่งซื้อ → "ต้องกรอกเบอร์โทร": when the shop turns it off, submit_order
-- accepts an order with no phone. A phone that is typed must still be a valid Thai mobile
-- number, and nothing changes while the setting is on (the default).
--
-- Patches the one phone check inside the live submit_order, so the rest of the function
-- (gifts, admin bills, stock) stays exactly as it is now. Safe to run twice.
do $$
declare
  v_old text := $q$if v_phone !~ '^0[6-9][0-9]{8}$' then$q$;
  v_new text := $q$if v_phone !~ '^0[6-9][0-9]{8}$' and not (v_phone = '' and coalesce((select s.value #>> '{order,needPhone}' from public.app_settings s where s.key = 'shop') = 'false', false)) then$q$;
  v_def text;
begin
  select pg_get_functiondef('public.submit_order(uuid,text,text,jsonb,uuid)'::regprocedure) into v_def;
  if position(v_new in v_def) > 0 then
    raise notice 'submit_order already allows an empty phone when the shop says so';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'submit_order: expected exactly one phone check, found a different function';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;
