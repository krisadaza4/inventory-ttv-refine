-- Inventory TTV: ลบสินค้า (2026-12-01)
-- รันใน Supabase SQL Editor ได้ซ้ำโดยไม่พัง
--
-- ผู้ใช้กำหนด: ลบได้เฉพาะสินค้าที่ "ปิดใช้งาน" แล้ว (admin / store_qc) ลบพร้อมประวัติของสินค้านั้น
-- (stock_movements, product_monthly_sales และ product_warehouses ตาม on delete cascade) ไม่ต้องให้คงเหลือเป็น 0
-- ห้ามลบสินค้าที่เป็นชิ้นส่วนของชุดสินค้า (Bundle) ต้องเอาออกจากชุดก่อน
-- online_issued_orders เก็บตามรหัส (ไม่มี FK) ไม่ลบ เพื่อยังกันเบิกคำสั่งซื้อซ้ำได้
-- authenticated ไม่มีสิทธิ์ delete ตาราง products / stock_movements ตรง จึงใช้ security definer และตรวจบทบาทเอง
-- คืน image_path ของสินค้าที่ลบ ให้แอปลบไฟล์รูปใน Storage ต่อ

create or replace function public.delete_products(p_ids uuid[])
returns table (id uuid, sku text, image_path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active text;
  v_bundles text;
begin
  if (select public.current_app_role()) is distinct from 'admin' and (select public.current_app_role()) is distinct from 'store_qc' then
    raise exception 'ลบสินค้าได้เฉพาะ Developer และ Store/QC' using errcode = '42501', hint = 'product_delete_forbidden';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    raise exception 'ไม่ได้เลือกสินค้า' using hint = 'product_delete_empty';
  end if;
  if cardinality(p_ids) > 500 then
    raise exception 'ลบได้ครั้งละไม่เกิน 500 รายการ' using hint = 'too_many_items';
  end if;

  select string_agg(p.sku, ', ' order by p.sku) into v_active
  from public.products p where p.id = any (p_ids) and p.active;
  if v_active is not null then
    raise exception 'ต้องปิดใช้งานก่อนจึงจะลบได้: %', v_active using hint = 'product_delete_active';
  end if;

  select string_agg(distinct p.sku || ' (ชุด ' || bi.bundle_sku || ')', ', ') into v_bundles
  from public.product_bundle_items bi join public.products p on p.id = bi.product_id
  where bi.product_id = any (p_ids);
  if v_bundles is not null then
    raise exception 'สินค้าเป็นชิ้นส่วนของชุดสินค้า เอาออกจากชุดก่อน: %', v_bundles using hint = 'product_delete_in_bundle';
  end if;

  delete from public.stock_movements m where m.product_id = any (p_ids);
  return query
    delete from public.products p where p.id = any (p_ids)
    returning p.id, p.sku, p.image_path;
end;
$$;

revoke all on function public.delete_products(uuid[]) from public, anon;
grant execute on function public.delete_products(uuid[]) to authenticated;
