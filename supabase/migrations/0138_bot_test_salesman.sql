-- The test salesman on Telegram (Sean, 2026-12-17): an order the bot submits for seanng@pjsb.com goes to the test
-- range (ORD-9001+, the website's own 'ORD-TEST-' counter — AppState TEST_ACCOUNT_EMAILS) and never touches stock,
-- as the website's New Order does for it.

create or replace function public.bot_submit_order(p_salesman uuid, p_order jsonb, p_stock jsonb)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_role text;
  v_status text;
  v_email text;
  v_test boolean;
  v_seq integer;
  v_id text;
  v_cols text;
  v_row jsonb;
begin
  select role, status, lower(email) into v_role, v_status, v_email from public.profiles where id = p_salesman;
  if v_role is distinct from 'salesman' or v_status is distinct from 'active' then
    raise exception 'Not an active salesman account.';
  end if;
  v_test := v_email in ('sktest@pjsb.com', 'seanng@pjsb.com');
  perform set_config('request.jwt.claims', json_build_object('sub', p_salesman, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_salesman::text, true);

  v_seq := case when v_test then public.next_order_seq('ORD-TEST-', 9001) else public.next_order_seq('ORD-', 1) end;
  v_id := 'ORD-' || lpad(v_seq::text, 4, '0');
  if not v_test and jsonb_array_length(coalesce(p_stock, '[]'::jsonb)) > 0 then
    perform public.plak_stock_deduct(p_stock);
  end if;

  -- only the columns the bot sends (the rest keep their defaults: created_at, ...)
  v_row := p_order || jsonb_build_object('id', v_id);
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into v_cols
    from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'orders' and v_row ? c.column_name;
  execute format('insert into public.orders (%1$s) select %1$s from jsonb_populate_record(null::public.orders, $1)', v_cols)
    using v_row;
  return v_id;
end;
$function$;
