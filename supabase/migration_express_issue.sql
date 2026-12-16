-- Inventory TTV: เบิกออกจาก CSV ใบกำกับสินค้าของโปรแกรมบัญชี Express (ฝ่ายขายส่ง) 2026-12-16
-- รันใน Supabase SQL Editor ได้ซ้ำโดยไม่พัง ไม่แตะข้อมูลเดิม ต้องมี migration_roles.sql และ migration_batch_issue.sql แล้ว
--
-- express_sku_map: จำว่ารหัสใน Express ตรงกับสินค้าไหนในระบบ (ผู้ใช้เลือกครั้งแรกแล้วระบบจำไว้)
--   product_id = null คือ "ไม่ใช่สินค้าในสต็อก ไม่ต้องเบิก" (เช่น ค่าขนส่ง)
-- express_issued_lines: ใบกำกับ + รหัส Express ที่เบิกไปแล้ว ใช้ข้ามรายการที่เคยเบิก
-- record_express_issue: บันทึกการจำรหัส + ใบกำกับ + เบิกออกทุกรายการใน transaction เดียว
--   แต่ละรายการมีวันที่ของตัวเอง (วันที่ในใบกำกับ) ใช้ได้เหมือนเบิกออกปกติ (admin / store_qc / staff)

create table if not exists public.express_sku_map (
  express_code text primary key,
  product_id   uuid references public.products (id) on delete cascade,
  updated_by   uuid not null default auth.uid() references public.profiles (id),
  updated_at   timestamptz not null default now(),
  constraint express_sku_map_code_valid check (express_code = upper(btrim(express_code)) and length(express_code) between 1 and 64)
);

create index if not exists express_sku_map_product_idx on public.express_sku_map using btree (product_id);
create index if not exists express_sku_map_updated_by_idx on public.express_sku_map using btree (updated_by);

alter table public.express_sku_map enable row level security;

drop policy if exists express_sku_map_select_with_role on public.express_sku_map;
create policy express_sku_map_select_with_role on public.express_sku_map
  for select to authenticated
  using ((select public.current_app_role()) is not null);

drop policy if exists express_sku_map_insert_recorders on public.express_sku_map;
create policy express_sku_map_insert_recorders on public.express_sku_map
  for insert to authenticated
  with check ((select public.current_app_role()) in ('admin', 'store_qc', 'staff') and updated_by = (select auth.uid()));

drop policy if exists express_sku_map_update_recorders on public.express_sku_map;
create policy express_sku_map_update_recorders on public.express_sku_map
  for update to authenticated
  using ((select public.current_app_role()) in ('admin', 'store_qc', 'staff'))
  with check ((select public.current_app_role()) in ('admin', 'store_qc', 'staff') and updated_by = (select auth.uid()));

revoke all on table public.express_sku_map from anon;
revoke delete, truncate on table public.express_sku_map from authenticated;
grant select, insert, update on table public.express_sku_map to authenticated;

create table if not exists public.express_issued_lines (
  invoice_no    text not null,
  express_code  text not null,
  movement_date date not null,
  customer      text,
  created_by    uuid not null default auth.uid() references public.profiles (id),
  created_at    timestamptz not null default now(),
  constraint express_issued_lines_pkey primary key (invoice_no, express_code),
  constraint express_issued_lines_invoice_valid check (length(invoice_no) between 1 and 32),
  constraint express_issued_lines_code_valid check (length(express_code) between 1 and 64)
);

create index if not exists express_issued_lines_created_by_idx on public.express_issued_lines using btree (created_by);

alter table public.express_issued_lines enable row level security;

drop policy if exists express_issued_lines_select_with_role on public.express_issued_lines;
create policy express_issued_lines_select_with_role on public.express_issued_lines
  for select to authenticated
  using ((select public.current_app_role()) is not null);

drop policy if exists express_issued_lines_insert_recorders on public.express_issued_lines;
create policy express_issued_lines_insert_recorders on public.express_issued_lines
  for insert to authenticated
  with check ((select public.current_app_role()) in ('admin', 'store_qc', 'staff') and created_by = (select auth.uid()));

-- ไม่มีสิทธิ์แก้ไข/ลบ (ประวัติการเบิกต้องคงอยู่)
revoke all on table public.express_issued_lines from anon;
revoke update, delete, truncate on table public.express_issued_lines from authenticated;
grant select, insert on table public.express_issued_lines to authenticated;

-- p_items    = [{ product_id, quantity, note, movement_date }] เบิกออก (type 'out') ทีละรายการ
-- p_lines    = [{ invoice_no, express_code, movement_date, customer }] ใบกำกับ + รหัสที่เบิก
-- p_mappings = [{ express_code, product_id | null }] รหัสที่ผู้ใช้เลือกให้จำไว้
create or replace function public.record_express_issue(p_items jsonb, p_lines jsonb, p_mappings jsonb default '[]'::jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_dup   text;
  v_item  jsonb;
  v_i     integer := 0;
  v_state text;
  v_hint  text;
  v_msg   text;
begin
  if (select public.current_app_role()) is null
     or (select public.current_app_role()) not in ('admin', 'store_qc', 'staff') then
    raise exception 'บัญชีนี้ดูข้อมูลได้อย่างเดียว บันทึกรายการไม่ได้' using errcode = '42501', hint = 'read_only_role';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ไม่มีรายการที่จะบันทึก' using hint = 'empty_batch';
  end if;
  if jsonb_array_length(p_items) > 500 then
    raise exception 'บันทึกครั้งเดียวได้ไม่เกิน 500 รายการ' using hint = 'too_many_items';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'ไม่มีเลขใบกำกับ' using hint = 'empty_orders';
  end if;
  if jsonb_array_length(p_lines) > 2000 then
    raise exception 'ใบกำกับมากเกินไปในครั้งเดียว' using hint = 'too_many_items';
  end if;

  select string_agg(distinct t.invoice_no || ' ' || t.express_code, ', ') into v_dup
  from jsonb_array_elements(p_lines) as l
  join public.express_issued_lines as t
    on t.invoice_no = l ->> 'invoice_no' and t.express_code = upper(btrim(l ->> 'express_code'));
  if v_dup is not null then
    raise exception 'มีรายการที่เบิกไปแล้ว: %', v_dup using hint = 'duplicate_order';
  end if;

  insert into public.express_issued_lines (invoice_no, express_code, movement_date, customer)
  select distinct on (l ->> 'invoice_no', upper(btrim(l ->> 'express_code')))
    l ->> 'invoice_no', upper(btrim(l ->> 'express_code')), (l ->> 'movement_date')::date, nullif(left(l ->> 'customer', 200), '')
  from jsonb_array_elements(p_lines) as l;

  if p_mappings is not null and jsonb_typeof(p_mappings) = 'array' then
    insert into public.express_sku_map (express_code, product_id, updated_by, updated_at)
    select distinct on (upper(btrim(m ->> 'express_code')))
      upper(btrim(m ->> 'express_code')), nullif(m ->> 'product_id', '')::uuid, (select auth.uid()), now()
    from jsonb_array_elements(p_mappings) as m
    on conflict (express_code) do update
      set product_id = excluded.product_id, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_i := v_i + 1;
    begin
      perform public.record_movement(
        (v_item ->> 'product_id')::uuid,
        'out',
        (v_item ->> 'quantity')::numeric,
        (v_item ->> 'movement_date')::date,
        nullif(v_item ->> 'note', ''),
        null
      );
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint, v_msg = message_text;
      raise exception 'รายการที่ %: %', v_i, v_msg
        using errcode = v_state, hint = coalesce(nullif(v_hint, ''), 'batch_item_failed');
    end;
  end loop;

  return v_i;
end;
$$;

revoke all on function public.record_express_issue(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.record_express_issue(jsonb, jsonb, jsonb) to authenticated;

-- ชุดสำหรับรหัสใน Express ที่เบิกเป็นชิ้นส่วน (ผู้ใช้กำหนด 2026-12-16): C30A = C30-A01 + IC30A, C40A = C40A-A01 + IC40A
-- แก้ไขภายหลังได้ที่หน้า จัดการสินค้า → ชุดสินค้า (Bundle) ไม่ทับชุดที่มีอยู่แล้ว
insert into public.product_bundles (sku, updated_by)
select v.sku, (select id from public.profiles where role = 'admin' order by created_at limit 1)
from (values ('C30A'), ('C40A')) as v (sku)
where exists (select 1 from public.profiles where role = 'admin')
on conflict (sku) do nothing;

insert into public.product_bundle_items (bundle_sku, product_id, quantity)
select v.bundle_sku, p.id, 1
from (values ('C30A', 'C30-A01'), ('C30A', 'IC30A'), ('C40A', 'C40A-A01'), ('C40A', 'IC40A')) as v (bundle_sku, product_sku)
join public.products p on p.sku = v.product_sku and p.active
join public.product_bundles b on b.sku = v.bundle_sku
on conflict (bundle_sku, product_id) do nothing;
