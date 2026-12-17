-- New orders need a proper X / Instagram username as the customer name: @ then 1-30
-- English letters, numbers, _ or . (no spaces, Thai letters or emoji). The order page
-- checks the same rule while the customer types (js/index.js CUSTOMER_NAME_RE).
-- Past orders are untouched, and the status page still finds them by any old name.
--
-- Patches the one name check inside the live submit_order, so the rest of the function
-- (gifts, bills, stock, phone) stays exactly as it is now. Safe to run twice.
do $$
declare
  v_old text := $q$if length(btrim(coalesce(p_customer, ''))) < 1 or length(btrim(p_customer)) > 100 then$q$;
  v_new text := $q$if btrim(coalesce(p_customer, '')) !~ '^@[A-Za-z0-9_.]{1,30}$' then$q$;
  v_def text;
begin
  select pg_get_functiondef('public.submit_order(uuid,text,text,jsonb,uuid)'::regprocedure) into v_def;
  if position(v_new in v_def) > 0 then
    raise notice 'submit_order already checks the X / Instagram name rule';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'submit_order: expected exactly one customer name check, found a different function';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;
