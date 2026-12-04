-- ผังชั้นวาง v1.26.0: ของบนพื้นโกดังในมุมมอง 3D (ทางเดิน, ทางเข้า, อาคาร/พื้นที่อื่น) label ว่าง = ไม่มีป้าย
-- รันหลัง migration_shelf_rack_direction.sql (รันซ้ำได้)
-- พิกัดเดียวกับโซน (เมตร): x ไปทางขวาของมุมบน (ทิศตะวันออก) z ลงล่างของมุมบน (ทิศใต้)
-- ทุกชนิดเป็นสี่เหลี่ยมแกนตรง: (x, z) = มุมซ้ายบน, w = กว้างตามแกน x, d = ลึกตามแกน z
-- heading_deg ใช้กับทางเข้าเท่านั้น = ทิศที่ลูกศรชี้ในมุมบน 0 = ขวา, 90 = ขึ้น, 180 = ซ้าย, 270 = ลง

create table if not exists public.floor_features (
  id          uuid not null default gen_random_uuid(),
  kind        text not null,
  x           numeric not null,
  z           numeric not null,
  w           numeric not null,
  d           numeric not null,
  heading_deg integer not null default 0,
  label       text,
  sort_order  integer not null default 0,
  constraint floor_features_pkey primary key (id),
  constraint floor_features_kind_valid check (kind in ('path', 'entrance', 'block')),
  constraint floor_features_range check (x between -500 and 500 and z between -500 and 500 and w > 0 and w <= 500 and d > 0 and d <= 500),
  constraint floor_features_heading_valid check (heading_deg in (0, 90, 180, 270)),
  constraint floor_features_label_valid check (label is null or length(label) between 1 and 40)
);

alter table public.floor_features enable row level security;

drop policy if exists floor_features_select_with_role on public.floor_features;
create policy floor_features_select_with_role on public.floor_features
  for select to authenticated using ((select public.current_app_role()) is not null);
drop policy if exists floor_features_write_full_access on public.floor_features;
create policy floor_features_write_full_access on public.floor_features
  for all to authenticated
  using ((select public.current_app_role()) in ('admin', 'store_qc'))
  with check ((select public.current_app_role()) in ('admin', 'store_qc'));

revoke all on table public.floor_features from anon;
grant select, insert, update, delete on table public.floor_features to authenticated;

-- ค่าเริ่มต้นตามภาพผังทางเดินที่ผู้ใช้ส่งมา (2026-12-04) ใส่เฉพาะเมื่อยังไม่มีข้อมูล
-- ทางเดินกว้าง 1.2 ม. กลางทางเดินระหว่างแถว และทางเชื่อมลอดช่องรถลอด (E/D-01..03, C-05..07/B-01..03)
insert into public.floor_features (kind, x, z, w, d, heading_deg, label, sort_order)
select v.kind, v.x, v.z, v.w, v.d, v.heading_deg, v.label, v.sort_order
from (values
  ('path',     3.0,   2.05,  20.58, 1.2,  0,   null,        1),  -- ระหว่าง F กับ E
  ('path',     20.95, 2.05,  1.2,   7.1,  0,   null,        2),  -- ลอด E/D ช่อง 01-03
  ('path',     3.0,   7.95,  20.58, 1.2,  0,   null,        3),  -- ทางหลัก ระหว่าง D กับ C ต่อจากทางเข้า
  ('path',     15.375, 7.95, 1.2,   7.3,  0,   null,        4),  -- ลอด C ช่อง 05-07 / B ช่อง 01-03
  ('path',     3.0,   14.05, 13.575, 1.2, 0,   null,        5),  -- ระหว่าง B กับ A
  ('entrance', 24.0,  7.95,  2.2,   1.2,  180, 'ทางเข้า',    6),
  ('block',    18.3,  11.6,  5.28,  5.7,  0,   null,        7)   -- อาคารอื่น (ไม่มีป้าย)
) as v(kind, x, z, w, d, heading_deg, label, sort_order)
where not exists (select 1 from public.floor_features);

-- ตรวจผล: ควรได้ 7 แถว
select kind, x, z, w, d, heading_deg, label from public.floor_features order by sort_order;
