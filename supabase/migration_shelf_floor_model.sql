-- ผังชั้นวาง: โมเดล 3D บนพื้นโกดัง (เช่น ถัง Praxair ข้างทางเข้า) รันหลัง migration_shelf_floor.sql (รันซ้ำได้)
-- kind = 'model': asset = ชื่อไฟล์ใน public/models (ไม่รวม .glb) วางกึ่งกลางสี่เหลี่ยม (x, z, w, d) ย่อ/ขยายให้ฐานพอดีสี่เหลี่ยม (คงสัดส่วน)
-- heading_deg = ทิศที่ด้านหน้าโมเดลหันไปในมุมบน 0 = ขวา (ตะวันออก), 90 = ขึ้น, 180 = ซ้าย, 270 = ลง
-- โมเดลที่มีท่าเดิน (เช่น worker) = คนเดินสุ่มไปตามทางเดิน ขนาดจริง เริ่มที่จุดทางเดินใกล้กรอบที่สุด

alter table public.floor_features add column if not exists asset text;

alter table public.floor_features drop constraint if exists floor_features_kind_valid;
alter table public.floor_features add constraint floor_features_kind_valid check (kind in ('path', 'entrance', 'block', 'model'));

alter table public.floor_features drop constraint if exists floor_features_asset_valid;
alter table public.floor_features add constraint floor_features_asset_valid check (
  (kind = 'model' and asset ~ '^[a-z0-9-]{1,40}$') or (kind <> 'model' and asset is null)
);

-- ถังก๊าซ Praxair (CO2 / O2) ในพื้นที่อาคารอื่น ข้างทางเข้า หันหน้าออกไปทางทิศตะวันออก (ตามรูปถ่ายหน้าคลัง)
insert into public.floor_features (kind, x, z, w, d, heading_deg, label, asset, sort_order)
select 'model', 18.3, 11.6, 2.81, 5.7, 0, null, 'praxair-tanks', 8
where not exists (select 1 from public.floor_features where kind = 'model' and asset = 'praxair-tanks');

-- พนักงานเดินสุ่มตามทางเดิน (public/models/worker.glb จาก Blender-Project/person ใส่ท่าเดินด้วย scripts/walk_export_web.py)
insert into public.floor_features (kind, x, z, w, d, heading_deg, label, asset, sort_order)
select 'model', 15.7, 8.2, 0.6, 0.6, 0, null, 'worker', 9
where not exists (select 1 from public.floor_features where kind = 'model' and asset = 'worker');

select kind, x, z, w, d, heading_deg, label, asset from public.floor_features order by sort_order;
