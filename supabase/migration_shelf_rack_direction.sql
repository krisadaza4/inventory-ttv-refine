-- ผังชั้นวาง v1.25.1: ทิศการนับคอลัมน์ของโซน (ใช้ในมุมมอง 3D)
-- รันหลัง migration_shelf_3d.sql (รันซ้ำได้)
-- แถวที่หันหน้าไปอีกทาง (เช่น แถว A, C, E ในแบบ Dwg.2.pdf) แต่นับเลขช่องตามแปลนเดียวกับแถวอื่น
-- = คอลัมน์ 1 อยู่ทางขวาเมื่อยืนหน้าแร็ค

alter table public.rack_zones add column if not exists cols_reversed boolean not null default false;

-- ตรวจผล: ควรได้ 1 แถว
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'rack_zones' and column_name = 'cols_reversed';
