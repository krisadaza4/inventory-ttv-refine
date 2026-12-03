-- Inventory TTV: ผังชั้นวางสินค้า (2026-12-03) แผนอยู่ใน docs/shelf-map-plan.md
-- รันใน Supabase SQL Editor ได้ซ้ำโดยไม่พัง ไม่แตะข้อมูลเดิม (products.location เดิมยังอยู่ ใช้เป็นหมายเหตุ)
--
-- รหัสช่อง = โซน-คอลัมน์-ชั้น เช่น A-01-6 (ชั้น 1 = ล่างสุด)
-- สิทธิ์ (ผู้ใช้กำหนด 2026-12-03):
--   ดูผัง                         ทุกบทบาทที่มี profile
--   แก้โครงผัง (โซน/ขนาด/ชื่อ/สี) admin, store_qc
--   วาง/ย้าย/เอาสินค้าออกจากช่อง  admin, store_qc, staff

-- 1) ตาราง ---------------------------------------------------------------------

create table if not exists public.rack_zones (
  code         text not null,
  name         text,
  cols         int  not null default 12,
  levels       int  not null default 6,
  gap_after    int[] not null default '{}',  -- มีทางเดินคั่นหลังคอลัมน์เหล่านี้
  sort_order   int  not null default 0,
  -- เผื่อเฟส 3D: ตำแหน่งในโกดัง (เมตร) และการหมุน
  floor_x      numeric,
  floor_y      numeric,
  rotation_deg numeric not null default 0,
  updated_at   timestamptz not null default now(),
  constraint rack_zones_pkey primary key (code),
  constraint rack_zones_code_valid check (code ~ '^[A-Z]{1,2}$'),
  constraint rack_zones_size_valid check (cols between 1 and 60 and levels between 1 and 12),
  constraint rack_zones_name_valid check (name is null or length(name) <= 60)
);

-- เฉพาะช่องที่ตั้งค่าพิเศษ (ชื่อเอง / สีเอง / ลบออกจากผัง) ช่องปกติไม่มีแถว
create table if not exists public.rack_cells (
  zone_code text not null references public.rack_zones (code) on update cascade on delete cascade,
  col       int  not null,
  level     int  not null,
  label     text,
  color     text,     -- 'gray' หรือเลข hue 0-359
  removed   boolean not null default false,
  constraint rack_cells_pkey primary key (zone_code, col, level),
  constraint rack_cells_label_valid check (label is null or length(label) between 1 and 30),
  constraint rack_cells_color_valid check (color is null or color ~ '^(gray|[0-9]{1,3})$')
);

-- สินค้าอยู่ช่องไหน: สินค้าหนึ่งอยู่ได้หลายช่อง ช่องหนึ่งมีได้หลายสินค้า qty ไม่บังคับ
create table if not exists public.product_placements (
  id         uuid not null default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  zone_code  text not null references public.rack_zones (code) on update cascade,
  col        int  not null,
  level      int  not null,
  qty        numeric(12, 2),
  updated_by uuid default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now(),
  constraint product_placements_pkey primary key (id),
  constraint product_placements_unique unique (product_id, zone_code, col, level),
  constraint product_placements_qty_valid check (qty is null or qty >= 0)
);

create index if not exists product_placements_cell_idx on public.product_placements using btree (zone_code, col, level);
create index if not exists product_placements_updated_by_idx on public.product_placements using btree (updated_by);

-- 2) ตรวจช่องก่อนวางสินค้า: ต้องอยู่ในขนาดโซน และช่องไม่ถูกลบออกจากผัง -----------

create or replace function public.check_product_placement()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_zone public.rack_zones;
begin
  select * into v_zone from public.rack_zones where code = new.zone_code;
  if v_zone.code is null or new.col < 1 or new.col > v_zone.cols or new.level < 1 or new.level > v_zone.levels then
    raise exception 'ไม่มีช่อง %-%-% ในผัง', new.zone_code, lpad(new.col::text, 2, '0'), new.level
      using hint = 'shelf_cell_invalid';
  end if;
  if exists (
    select 1 from public.rack_cells
    where zone_code = new.zone_code and col = new.col and level = new.level and removed
  ) then
    raise exception 'ช่อง %-%-% ถูกลบออกจากผังอยู่ คืนช่องก่อน', new.zone_code, lpad(new.col::text, 2, '0'), new.level
      using hint = 'shelf_cell_removed';
  end if;
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

drop trigger if exists product_placements_check on public.product_placements;
create trigger product_placements_check
  before insert or update on public.product_placements
  for each row execute function public.check_product_placement();

-- ลบช่องออกจากผังได้เฉพาะช่องที่ไม่มีสินค้า
create or replace function public.check_rack_cell()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.removed and exists (
    select 1 from public.product_placements
    where zone_code = new.zone_code and col = new.col and level = new.level
  ) then
    raise exception 'ช่องนี้ยังมีสินค้าอยู่ เอาสินค้าออกก่อนลบช่อง' using hint = 'shelf_cell_not_empty';
  end if;
  return new;
end;
$$;

drop trigger if exists rack_cells_check on public.rack_cells;
create trigger rack_cells_check
  before insert or update on public.rack_cells
  for each row execute function public.check_rack_cell();

-- 3) RLS ------------------------------------------------------------------------

alter table public.rack_zones enable row level security;
alter table public.rack_cells enable row level security;
alter table public.product_placements enable row level security;

drop policy if exists rack_zones_select_with_role on public.rack_zones;
create policy rack_zones_select_with_role on public.rack_zones
  for select to authenticated using ((select public.current_app_role()) is not null);
drop policy if exists rack_zones_write_full_access on public.rack_zones;
create policy rack_zones_write_full_access on public.rack_zones
  for all to authenticated
  using ((select public.current_app_role()) in ('admin', 'store_qc'))
  with check ((select public.current_app_role()) in ('admin', 'store_qc'));

drop policy if exists rack_cells_select_with_role on public.rack_cells;
create policy rack_cells_select_with_role on public.rack_cells
  for select to authenticated using ((select public.current_app_role()) is not null);
drop policy if exists rack_cells_write_full_access on public.rack_cells;
create policy rack_cells_write_full_access on public.rack_cells
  for all to authenticated
  using ((select public.current_app_role()) in ('admin', 'store_qc'))
  with check ((select public.current_app_role()) in ('admin', 'store_qc'));

drop policy if exists product_placements_select_with_role on public.product_placements;
create policy product_placements_select_with_role on public.product_placements
  for select to authenticated using ((select public.current_app_role()) is not null);
drop policy if exists product_placements_write_recorders on public.product_placements;
create policy product_placements_write_recorders on public.product_placements
  for all to authenticated
  using ((select public.current_app_role()) in ('admin', 'store_qc', 'staff'))
  with check ((select public.current_app_role()) in ('admin', 'store_qc', 'staff'));

revoke all on table public.rack_zones, public.rack_cells, public.product_placements from anon;
grant select, insert, update, delete on table public.rack_zones, public.rack_cells, public.product_placements to authenticated;

-- 4) เปลี่ยนขนาดโซน: ห้ามตัดคอลัมน์/ชั้นที่ยังมีสินค้า ลบการตั้งค่าช่องที่หลุดขอบ ------

create or replace function public.resize_rack_zone(p_code text, p_cols int, p_levels int)
returns public.rack_zones
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.rack_zones;
begin
  if (select public.current_app_role()) is distinct from 'admin' and (select public.current_app_role()) is distinct from 'store_qc' then
    raise exception 'แก้ผังชั้นวางได้เฉพาะ Developer และ Store/QC' using errcode = '42501', hint = 'shelf_forbidden';
  end if;
  if p_cols is null or p_levels is null or p_cols not between 1 and 60 or p_levels not between 1 and 12 then
    raise exception 'จำนวนคอลัมน์ต้องอยู่ระหว่าง 1-60 และชั้น 1-12' using hint = 'shelf_size_invalid';
  end if;
  if exists (
    select 1 from public.product_placements
    where zone_code = p_code and (col > p_cols or level > p_levels)
  ) then
    raise exception 'มีสินค้าอยู่ในคอลัมน์หรือชั้นที่จะตัดออก ย้ายสินค้าก่อน' using hint = 'shelf_resize_blocked';
  end if;

  update public.rack_zones
  set cols = p_cols,
      levels = p_levels,
      gap_after = array(select g from unnest(gap_after) as g where g < p_cols order by g),
      updated_at = now()
  where code = p_code
  returning * into v_row;
  if v_row.code is null then
    raise exception 'ไม่พบโซน %', p_code using hint = 'shelf_cell_invalid';
  end if;

  delete from public.rack_cells where zone_code = p_code and (col > p_cols or level > p_levels);
  return v_row;
end;
$$;

revoke all on function public.resize_rack_zone(text, int, int) from public, anon;
grant execute on function public.resize_rack_zone(text, int, int) to authenticated;

-- ลบโซน: ต้องไม่มีสินค้าในโซน
create or replace function public.delete_rack_zone(p_code text)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select public.current_app_role()) is distinct from 'admin' and (select public.current_app_role()) is distinct from 'store_qc' then
    raise exception 'แก้ผังชั้นวางได้เฉพาะ Developer และ Store/QC' using errcode = '42501', hint = 'shelf_forbidden';
  end if;
  if exists (select 1 from public.product_placements where zone_code = p_code) then
    raise exception 'โซนนี้ยังมีสินค้าอยู่ ย้ายสินค้าออกก่อนลบโซน' using hint = 'shelf_zone_not_empty';
  end if;
  delete from public.rack_zones where code = p_code;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.delete_rack_zone(text) from public, anon;
grant execute on function public.delete_rack_zone(text) to authenticated;

-- 5) โซนเริ่มต้น A-F ขนาด 12 คอลัมน์ × 6 ชั้น แร็คติดกันทีละ 2 (เหมือนผังเดิม) -------

insert into public.rack_zones (code, name, cols, levels, gap_after, sort_order)
select z.code, null, 12, 6, '{2,4,6,8,10}', z.ord
from (values ('A', 1), ('B', 2), ('C', 3), ('D', 4), ('E', 5), ('F', 6)) as z (code, ord)
where not exists (select 1 from public.rack_zones)
on conflict (code) do nothing;

-- ตรวจผล: ควรได้ 3 แถว
select table_name from information_schema.tables
where table_schema = 'public' and table_name in ('rack_zones', 'rack_cells', 'product_placements')
order by table_name;
