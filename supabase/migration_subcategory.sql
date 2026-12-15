-- หมวดย่อยสินค้า (ใช้กับหมวด "สินค้าออนไลน์" และ "อะไหล่") รันใน Supabase SQL Editor ครั้งเดียว รันซ้ำได้
-- '' = ไม่ระบุ รายการหมวดย่อยที่เลือกได้อยู่ใน src/lib/subcategory.js

alter table public.products add column if not exists subcategory text not null default '';

grant insert (subcategory) on public.products to authenticated;
grant update (subcategory) on public.products to authenticated;

-- view เดิม + subcategory ต่อท้าย (create or replace view เพิ่มคอลัมน์ได้เฉพาะท้ายสุด)
create or replace view public.product_stock
with (security_invoker = true)
as
select
  p.id,
  p.sku,
  p.barcode,
  p.name,
  p.category,
  p.unit,
  p.reorder_point,
  p.active,
  p.created_at,
  p.updated_at,
  coalesce(sum(case m.type
    when 'in' then m.quantity
    when 'adjust' then m.quantity
    when 'repaired' then m.quantity
    when 'out' then -m.quantity
    when 'to_repair' then -m.quantity
    else 0 end), 0)::numeric(12, 2) as on_hand,
  p.image_path,
  p.location,
  p.avg_monthly_sales,
  coalesce(sum(case m.type
    when 'to_repair' then m.quantity
    when 'repaired' then -m.quantity
    when 'write_off' then -m.quantity
    else 0 end), 0)::numeric(12, 2) as repair_qty,
  p.legacy_sku,
  coalesce(sum(case m.type
    when 'transfer_in' then m.quantity
    when 'transfer_out' then -m.quantity
    when 'out' then -coalesce(m.warehouse_qty, 0)
    else 0 end), 0)::numeric(12, 2) as sub_qty,
  p.subcategory
from public.products p
left join public.stock_movements m on m.product_id = p.id
group by p.id;

grant select on public.product_stock to authenticated;

-- ค่าเริ่มต้นจากรหัสสินค้า (2026-12-15) ใส่เฉพาะแถวที่ยังไม่ระบุ ไม่ทับค่าที่แก้ไว้แล้ว
-- อะไหล่ใช้หมวดย่อยเดียวกับสินค้าออนไลน์ตามประเภทเครื่อง
update public.products set subcategory = case
  when sku ~ '^(GL-|GP-|GLS|GP001)' then 'เตากล่อง'
  when sku ~ '^(SK|WX|ZL|GH)' then 'เตาปิ้งย่าง'
  when sku ~ '^(AP|BLR|CM|FM|IM-|VC|IC-)' then 'เครื่องใช้ไฟฟ้า'
  when sku ~ '^(I?KB|I?C[0-9]+A-VAB)' then 'เตาKB'
  when sku ~ '^(RP|MG25|TG25|ชุดหัวล๊อคแป๊บ)' then 'ปั้มสูบน้ำมัน'
  when sku ~ '^(VHB|VHP|VLP|LGT|LGW|LTP|LCH)' then 'อุปกรณ์แก๊ส'
  when sku ~ '^GC' then 'เฟอร์นิเจอร์'
  else ''
end
where category in ('สินค้าออนไลน์', 'อะไหล่') and subcategory = '';

-- ตรวจผล: จำนวนต่อหมวดย่อย ('' = ยังไม่จัด)
select category, subcategory, count(*) from public.products
where category in ('สินค้าออนไลน์', 'อะไหล่')
group by 1, 2 order by 1, 3 desc;
