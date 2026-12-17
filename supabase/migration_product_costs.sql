-- ราคาทุนสินค้า (v1.39.0) รันใน Supabase SQL Editor ครั้งเดียว รันซ้ำได้
-- ข้อมูลลับ: อ่าน/เขียนได้เฉพาะ Developer (admin), กรรมการผู้จัดการ (manager) และฝ่ายบัญชี (accounting)
-- บทบาทอื่น (รวม Store/QC) อ่านไม่ได้แม้เรียก API ตรง ผู้ใช้กำหนด 2026-12-17
-- ทุนต่อหน่วยมาจาก Express (คิดแบบเข้าก่อนออกก่อน) หรือฝ่ายบัญชีกรอกเอง มูลค่า = คงเหลือในระบบนี้ × ทุนต่อหน่วย

create or replace function public.can_view_costs()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((select public.current_app_role()) in ('admin', 'manager', 'accounting'), false);
$$;

revoke all on function public.can_view_costs() from public, anon;
grant execute on function public.can_view_costs() to authenticated;

create table if not exists public.product_costs (
  product_id  uuid primary key references public.products (id) on delete cascade,
  unit_cost   numeric(14, 4) not null,
  source      text not null default 'manual',
  -- รหัสใน Express ที่ใช้จับคู่ (นำเข้าจากไฟล์) ว่าง = กรอกเอง
  express_code text,
  note        text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users (id) on delete set null,

  constraint product_costs_unit_cost_non_neg check (unit_cost >= 0),
  constraint product_costs_source_valid check (source in ('express', 'manual')),
  constraint product_costs_note_len check (note is null or char_length(note) <= 200)
);

-- ประวัติการเปลี่ยนทุน: บันทึกอัตโนมัติด้วย trigger เขียนตรงไม่ได้
create table if not exists public.product_cost_history (
  id          bigint generated always as identity primary key,
  product_id  uuid not null references public.products (id) on delete cascade,
  old_cost    numeric(14, 4),
  new_cost    numeric(14, 4),
  source      text,
  changed_at  timestamptz not null default now(),
  changed_by  uuid references auth.users (id) on delete set null
);

create index if not exists product_cost_history_product_idx
  on public.product_cost_history using btree (product_id, changed_at desc);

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
  else
    insert into public.product_cost_history (product_id, old_cost, new_cost, source, changed_by)
    values (old.product_id, old.unit_cost, null, old.source, auth.uid());
    return old;
  end if;
end;
$$;

revoke all on function public.log_product_cost_change() from public, anon, authenticated;

-- แก้ทุนเมื่อไร ใครแก้ (ไม่เชื่อค่าที่ส่งมาจากหน้าเว็บ)
create or replace function public.stamp_product_cost()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

revoke all on function public.stamp_product_cost() from public, anon, authenticated;

drop trigger if exists product_costs_stamp on public.product_costs;
create trigger product_costs_stamp
  before insert or update on public.product_costs
  for each row execute function public.stamp_product_cost();

drop trigger if exists product_costs_history on public.product_costs;
create trigger product_costs_history
  after insert or update or delete on public.product_costs
  for each row execute function public.log_product_cost_change();

alter table public.product_costs enable row level security;
alter table public.product_cost_history enable row level security;

revoke all on public.product_costs from anon, authenticated;
revoke all on public.product_cost_history from anon, authenticated;
grant select, delete on public.product_costs to authenticated;
grant insert (product_id, unit_cost, source, express_code, note) on public.product_costs to authenticated;
-- upsert (นำเข้าซ้ำ) เขียน ON CONFLICT DO UPDATE ทุกคอลัมน์ที่ส่ง
grant update (product_id, unit_cost, source, express_code, note) on public.product_costs to authenticated;
grant select on public.product_cost_history to authenticated;

drop policy if exists "product_costs_select" on public.product_costs;
create policy "product_costs_select"
  on public.product_costs for select
  to authenticated
  using ((select public.can_view_costs()));

drop policy if exists "product_costs_insert" on public.product_costs;
create policy "product_costs_insert"
  on public.product_costs for insert
  to authenticated
  with check ((select public.can_view_costs()));

drop policy if exists "product_costs_update" on public.product_costs;
create policy "product_costs_update"
  on public.product_costs for update
  to authenticated
  using ((select public.can_view_costs()))
  with check ((select public.can_view_costs()));

drop policy if exists "product_costs_delete" on public.product_costs;
create policy "product_costs_delete"
  on public.product_costs for delete
  to authenticated
  using ((select public.can_view_costs()));

drop policy if exists "product_cost_history_select" on public.product_cost_history;
create policy "product_cost_history_select"
  on public.product_cost_history for select
  to authenticated
  using ((select public.can_view_costs()));

-- ตรวจผล: product_costs 4 นโยบาย, product_cost_history 1 นโยบาย
select tablename, policyname, cmd from pg_policies
where schemaname = 'public' and tablename in ('product_costs', 'product_cost_history')
order by tablename, policyname;
