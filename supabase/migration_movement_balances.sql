-- คงเหลือหลังแต่ละรายการในประวัติการเคลื่อนไหว (v1.46.0)
-- เพิ่มฟังก์ชันอ่านอย่างเดียว 1 ตัว ไม่แก้ตารางหรือข้อมูลเดิม รันซ้ำได้
-- ยอด = ผลรวมสะสมของดีต่อสินค้า สูตรเดียวกับ on_hand ใน view product_stock
-- ลำดับต้องกลับด้านกับที่หน้าประวัติเรียง (movement_date desc, created_at desc, id asc)
-- รายการย้อนหลังจึงแทรกตามวันที่ของรายการ และยอดหลังจากนั้นขยับตาม
create or replace function public.movement_balances(p_ids uuid[])
returns table (id uuid, balance numeric)
language sql
stable
security invoker
set search_path to ''
as $$
  select b.id, b.balance
  from (
    select
      m.id,
      sum(
        case m.type
          when 'in' then m.quantity
          when 'adjust' then m.quantity
          when 'repaired' then m.quantity
          when 'out' then -m.quantity
          when 'to_repair' then -m.quantity
          else 0
        end
      ) over (
        partition by m.product_id
        order by m.movement_date, m.created_at, m.id desc
        rows between unbounded preceding and current row
      ) as balance
    from public.stock_movements m
    where m.product_id in (select x.product_id from public.stock_movements x where x.id = any (p_ids))
  ) b
  where b.id = any (p_ids);
$$;

revoke all on function public.movement_balances(uuid[]) from public, anon;
grant execute on function public.movement_balances(uuid[]) to authenticated;
