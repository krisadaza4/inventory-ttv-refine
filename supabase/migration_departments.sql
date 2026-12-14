-- Inventory TTV: เพิ่มแผนกให้กรรมการผู้จัดการ (MD) เลือกตอนสร้าง/แก้บัญชี (2026-12-14)
-- รันใน Supabase SQL Editor ได้ซ้ำโดยไม่พัง ไม่แตะข้อมูลเดิม
--
-- 'manager' ในฐานข้อมูล = กรรมการผู้จัดการ (MD) เปลี่ยนแค่ชื่อที่แสดงในแอป ค่าในฐานข้อมูลคงเดิม
-- แผนกใหม่ทั้งหมดดูข้อมูลได้อย่างเดียว (ผู้ใช้อนุมัติ 2026-12-14): ของเข้า-ออกคลังผ่าน Store/QC
--   hr           ฝ่ายบุคคล
--   sales        ฝ่ายขาย
--   purchasing   ฝ่ายจัดซื้อ
--   production   ฝ่ายผลิต
--   maintenance  ฝ่ายซ่อมบำรุง
-- ไม่ต้องแก้ record_movement / RLS: ทุกจุดตรวจเป็นรายชื่อบทบาทที่ "ทำได้" บทบาทที่ไม่อยู่ในรายชื่อจึงดูได้อย่างเดียว
-- (ดูได้เพราะ policy *_select_with_role ตรวจแค่ว่ามีบทบาท)

alter table public.profiles drop constraint if exists profiles_role_valid;
alter table public.profiles add constraint profiles_role_valid
  check (role in (
    'admin', 'store_qc', 'staff', 'manager', 'marketing', 'accounting',
    'hr', 'sales', 'purchasing', 'production', 'maintenance'
  ));

-- ข้อความของตัวดักเปลี่ยนอีเมล (migration_user_admin.sql) ใช้ชื่อตำแหน่งใหม่
create or replace function public.guard_auth_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target text;
begin
  if coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change then
    v_target := lower(new.email_change);
  elsif new.email is distinct from old.email then
    v_target := lower(new.email);
  else
    return new;
  end if;

  delete from public.email_change_grants g
  where g.user_id = new.id
    and g.new_email = v_target
    and g.expires_at > now();

  if not found then
    raise exception 'เปลี่ยนอีเมลได้เฉพาะ Developer หรือกรรมการผู้จัดการ ผ่านหน้าจัดการผู้ใช้'
      using errcode = '42501', hint = 'email_change_forbidden';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_auth_email_change() from public, anon, authenticated;
