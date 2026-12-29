-- ต้นทุนต่อล็อต (v1.45.0) รันใน Supabase SQL Editor หลัง migration_product_costs.sql รันซ้ำได้
-- 1 สินค้ามีได้หลายล็อต แต่ละล็อตมี วันที่ เลขล็อต จำนวนรับเข้า และทุนต่อหน่วยของตัวเอง
-- จำนวนที่เหลือของแต่ละล็อตไม่เก็บ: หน้าเว็บคิดจากคงเหลือในระบบแบบเข้าก่อนออกก่อน (src/lib/costs.js)
-- ข้อมูลลับ: ใช้ can_view_costs() ชุดเดียวกับ product_costs (Developer, MD, ฝ่ายบัญชี)

create table if not exists public.product_cost_lots (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id) on delete cascade,
  lot_date    date not null,
  lot_no      text,
  -- จำนวนรับเข้าของล็อต ว่าง = ไม่ทราบ (ล็อตนี้รับส่วนที่เหลือทั้งหมด)
  qty         numeric(12, 2),
  unit_cost   numeric(14, 4) not null,
  source      text not null default 'manual',
  -- กุญแจของแถวในไฟล์บัญชี (รหัส Express + เลขที่เอกสาร) กันนำเข้าซ้ำ ว่าง = กรอกเอง
  import_key  text,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users (id) on delete set null,

  constraint product_cost_lots_import_key_unique unique (import_key),
  constraint product_cost_lots_qty_positive check (qty is null or qty > 0),
  constraint product_cost_lots_unit_cost_non_neg check (unit_cost >= 0),
  constraint product_cost_lots_source_valid check (source in ('import', 'manual')),
  constraint product_cost_lots_lot_no_len check (lot_no is null or char_length(lot_no) <= 60),
  constraint product_cost_lots_note_len check (note is null or char_length(note) <= 200)
);

create index if not exists product_cost_lots_product_idx
  on public.product_cost_lots using btree (product_id, lot_date desc);

-- ประวัติการเพิ่ม/แก้/ลบล็อต: บันทึกด้วย trigger เขียนตรงไม่ได้
create table if not exists public.product_cost_lot_history (
  id          bigint generated always as identity primary key,
  product_id  uuid not null references public.products (id) on delete cascade,
  lot_id      uuid not null,
  action      text not null,
  old_lot     jsonb,
  new_lot     jsonb,
  changed_at  timestamptz not null default now(),
  changed_by  uuid references auth.users (id) on delete set null
);

create index if not exists product_cost_lot_history_product_idx
  on public.product_cost_lot_history using btree (product_id, changed_at desc);

create or replace function public.log_product_cost_lot_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_product uuid;
  v_lot uuid;
begin
  if tg_op <> 'INSERT' then
    v_old := jsonb_build_object('lot_date', old.lot_date, 'lot_no', old.lot_no, 'qty', old.qty, 'unit_cost', old.unit_cost);
    v_product := old.product_id;
    v_lot := old.id;
  end if;
  if tg_op <> 'DELETE' then
    v_new := jsonb_build_object('lot_date', new.lot_date, 'lot_no', new.lot_no, 'qty', new.qty, 'unit_cost', new.unit_cost);
    v_product := new.product_id;
    v_lot := new.id;
  end if;
  -- ลบสินค้าทั้งตัว (cascade): ไม่มีสินค้าให้อ้างอิงแล้ว ไม่ต้องเก็บประวัติ
  if tg_op = 'DELETE' and not exists (select 1 from public.products p where p.id = v_product) then
    return null;
  end if;
  if v_old is distinct from v_new then
    insert into public.product_cost_lot_history (product_id, lot_id, action, old_lot, new_lot, changed_by)
    values (v_product, v_lot, lower(tg_op), v_old, v_new, auth.uid());
  end if;
  return null;
end;
$$;

revoke all on function public.log_product_cost_lot_change() from public, anon, authenticated;
-- stamp_product_cost() มาจาก migration_product_costs.sql (ใส่ updated_at / updated_by)

drop trigger if exists product_cost_lots_stamp on public.product_cost_lots;
create trigger product_cost_lots_stamp
  before insert or update on public.product_cost_lots
  for each row execute function public.stamp_product_cost();

drop trigger if exists product_cost_lots_history on public.product_cost_lots;
create trigger product_cost_lots_history
  after insert or update or delete on public.product_cost_lots
  for each row execute function public.log_product_cost_lot_change();

alter table public.product_cost_lots enable row level security;
alter table public.product_cost_lot_history enable row level security;

revoke all on public.product_cost_lots from anon, authenticated;
revoke all on public.product_cost_lot_history from anon, authenticated;
grant select, delete on public.product_cost_lots to authenticated;
grant insert (product_id, lot_date, lot_no, qty, unit_cost, source, import_key, note) on public.product_cost_lots to authenticated;
-- ย้ายล็อตไปสินค้าอื่น หรือแก้ import_key ไม่ได้
grant update (lot_date, lot_no, qty, unit_cost, source, note) on public.product_cost_lots to authenticated;
grant select on public.product_cost_lot_history to authenticated;

drop policy if exists "product_cost_lots_select" on public.product_cost_lots;
create policy "product_cost_lots_select"
  on public.product_cost_lots for select
  to authenticated
  using ((select public.can_view_costs()));

drop policy if exists "product_cost_lots_insert" on public.product_cost_lots;
create policy "product_cost_lots_insert"
  on public.product_cost_lots for insert
  to authenticated
  with check ((select public.can_view_costs()));

drop policy if exists "product_cost_lots_update" on public.product_cost_lots;
create policy "product_cost_lots_update"
  on public.product_cost_lots for update
  to authenticated
  using ((select public.can_view_costs()))
  with check ((select public.can_view_costs()));

drop policy if exists "product_cost_lots_delete" on public.product_cost_lots;
create policy "product_cost_lots_delete"
  on public.product_cost_lots for delete
  to authenticated
  using ((select public.can_view_costs()));

drop policy if exists "product_cost_lot_history_select" on public.product_cost_lot_history;
create policy "product_cost_lot_history_select"
  on public.product_cost_lot_history for select
  to authenticated
  using ((select public.can_view_costs()));

-- ทุนที่กรอกไว้แบบเดิม (1 สินค้า 1 ราคา) ย้ายมาเป็นล็อตไม่ระบุจำนวน
-- ข้ามสินค้าที่เคยมีล็อตแล้ว (รันซ้ำจึงไม่เพิ่มซ้ำ และไม่คืนล็อตที่ลบไป) ตารางเดิมไม่ถูกแก้
insert into public.product_cost_lots (product_id, lot_date, unit_cost, source, note)
select c.product_id, (c.updated_at at time zone 'Asia/Bangkok')::date, c.unit_cost, 'manual',
       coalesce(c.note, 'ย้ายจากทุนที่กรอกไว้เดิม')
from public.product_costs c
where not exists (select 1 from public.product_cost_lot_history h where h.product_id = c.product_id);

-- แก้ของเดิม (v1.39.0): ลบสินค้าที่มีแถวใน product_costs ไม่ได้ เพราะ trigger เขียนประวัติของสินค้าที่เพิ่งถูกลบ
create or replace function public.log_product_cost_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.product_cost_history (product_id, old_cost, new_cost, source, changed_by)
    values (new.product_id, null, new.unit_cost, new.source, auth.uid());
    return new;
  elsif tg_op = 'UPDATE' then
    if new.unit_cost is distinct from old.unit_cost or new.source is distinct from old.source then
      insert into public.product_cost_history (product_id, old_cost, new_cost, source, changed_by)
      values (new.product_id, old.unit_cost, new.unit_cost, new.source, auth.uid());
    end if;
    return new;
  elsif exists (select 1 from public.products p where p.id = old.product_id) then
    insert into public.product_cost_history (product_id, old_cost, new_cost, source, changed_by)
    values (old.product_id, old.unit_cost, null, old.source, auth.uid());
  end if;
  return old;
end;
$$;

-- ตรวจผล: product_cost_lots 4 นโยบาย, product_cost_lot_history 1 นโยบาย
select tablename, policyname, cmd from pg_policies
where schemaname = 'public' and tablename in ('product_cost_lots', 'product_cost_lot_history')
order by tablename, policyname;
