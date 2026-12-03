-- ผังชั้นวางเฟส 2 (v1.25.0): มุมมองโกดัง 3D + วิเคราะห์การหยิบสินค้า
-- รันหลัง migration_shelf_map.sql (รันซ้ำได้)
-- ตำแหน่งโซนบนพื้นโกดังใช้คอลัมน์ floor_x / floor_y / rotation_deg ที่เตรียมไว้ตั้งแต่เฟส 1 (หน่วยเมตร / องศา)

-- 1) ตำแหน่งโซนบนพื้น: จำกัดค่าให้อยู่ในช่วงที่สมเหตุสมผล ---------------------------------

alter table public.rack_zones drop constraint if exists rack_zones_floor_range;
alter table public.rack_zones add constraint rack_zones_floor_range check (
  (floor_x is null or floor_x between -500 and 500)
  and (floor_y is null or floor_y between -500 and 500)
  and rotation_deg in (0, 90, 180, 270)
);

-- 2) สถิติการเบิกออกต่อสินค้า ตั้งแต่วันที่ p_from (ค่าเริ่มต้น 90 วันล่าสุด) ----------------
-- picks = จำนวนครั้งที่เบิก (ความถี่การหยิบ) qty = จำนวนชิ้นรวม
-- คำนวณในฐานข้อมูล ไม่ต้องดึงประวัติทั้งหมดมาที่เครื่อง และอ่านได้ตามสิทธิ์ RLS ของ stock_movements

create or replace function public.shelf_movement_stats(p_from date default null)
returns table (product_id uuid, picks bigint, qty numeric, last_date date)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.product_id, count(*)::bigint, sum(abs(m.quantity)), max(m.movement_date)
  from public.stock_movements as m
  where m.type = 'out'
    and m.movement_date >= coalesce(p_from, current_date - 90)
  group by m.product_id
$$;

revoke all on function public.shelf_movement_stats(date) from public, anon;
grant execute on function public.shelf_movement_stats(date) to authenticated;

-- ตรวจผล: ควรได้ 1 แถว
select proname from pg_proc where proname = 'shelf_movement_stats';
