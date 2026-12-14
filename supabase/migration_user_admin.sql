-- Inventory TTV: จัดการผู้ใช้ในแอป (2026-12-14)
-- รันใน Supabase SQL Editor ได้ซ้ำโดยไม่พัง ใช้คู่กับ Edge Function supabase/functions/manage-users
--
-- ใครทำอะไรได้ (ตรวจใน Edge Function ฝั่งเซิร์ฟเวอร์):
--   admin    สร้าง/แก้ทุกบัญชี
--   manager  สร้าง/แก้ทุกบัญชี ยกเว้นบัญชี admin และตั้งใครเป็น admin ไม่ได้
--   ทุกคน     เปลี่ยนบทบาทหรือระงับบัญชีตัวเองไม่ได้ (กันล็อกตัวเองออก)
--   บทบาทอื่น ไม่เห็นเมนูและเรียก Edge Function ไม่ได้
-- ผู้ใช้เปลี่ยนอีเมลตัวเองไม่ได้ (ข้อ 3) เปลี่ยนได้ผ่าน Edge Function เท่านั้น

-- 1) ประวัติการจัดการผู้ใช้ -------------------------------------------------------
-- เขียนได้เฉพาะ Edge Function (service role) อ่านได้เฉพาะ admin / manager
create table if not exists public.user_admin_log (
  id         bigint generated always as identity primary key,
  actor_id   uuid references auth.users (id) on delete set null,
  target_id  uuid references auth.users (id) on delete set null,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists user_admin_log_created_at_idx on public.user_admin_log (created_at desc);

revoke all on public.user_admin_log from anon, authenticated;
grant select on public.user_admin_log to authenticated;
alter table public.user_admin_log enable row level security;

drop policy if exists "user_admin_log_select_admin_manager" on public.user_admin_log;
create policy "user_admin_log_select_admin_manager"
  on public.user_admin_log for select
  to authenticated
  using ((select public.current_app_role()) in ('admin', 'manager'));

-- 2) ใบอนุญาตเปลี่ยนอีเมล ---------------------------------------------------------
-- Edge Function ใส่แถวไว้ก่อนเปลี่ยนอีเมล (อายุ 2 นาที) ตัวดักในข้อ 3 ใช้แล้วลบทิ้ง
-- ผู้ใช้ทั่วไปไม่มีสิทธิ์อ่าน/เขียนตารางนี้เลย
create table if not exists public.email_change_grants (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  new_email  text not null,
  expires_at timestamptz not null
);

revoke all on public.email_change_grants from anon, authenticated;
alter table public.email_change_grants enable row level security;

-- 3) ตัวดัก: เปลี่ยนอีเมลได้เฉพาะเมื่อมีใบอนุญาต -------------------------------------
-- ทั้ง updateUser ของผู้ใช้เอง (เขียน email_change รอยืนยัน) และ admin API (เขียน email ตรง) ผ่าน GoTrue
-- ด้วย role เดียวกัน จึงแยกด้วยใบอนุญาตแทน ทำงานเฉพาะตอนอีเมลเปลี่ยน ไม่กระทบการเข้าสู่ระบบ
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
    -- ล้างคำขอเปลี่ยนที่ค้างอยู่ หรือไม่ได้เปลี่ยนอะไร
    return new;
  end if;

  delete from public.email_change_grants g
  where g.user_id = new.id
    and g.new_email = v_target
    and g.expires_at > now();

  if not found then
    raise exception 'เปลี่ยนอีเมลได้เฉพาะ Developer หรือ Manager ผ่านหน้าจัดการผู้ใช้'
      using errcode = '42501', hint = 'email_change_forbidden';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_auth_email_change() from public, anon, authenticated;

drop trigger if exists guard_email_change on auth.users;
create trigger guard_email_change
  before update on auth.users
  for each row
  when (old.email is distinct from new.email or old.email_change is distinct from new.email_change)
  execute function public.guard_auth_email_change();

-- 4) บัญชีที่ถูกระงับหมดสิทธิ์ทันที --------------------------------------------------
-- token ที่ออกไปแล้วยังใช้ได้อีกไม่เกิน 1 ชั่วโมง จึงให้ current_app_role คืน null
-- RLS และ record_movement ทุกตัวใช้ฟังก์ชันนี้ บัญชีที่ระงับจึงอ่าน/บันทึกอะไรไม่ได้ตั้งแต่วินาทีที่ระงับ
create or replace function public.current_app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = (select auth.uid())
    and (u.banned_until is null or u.banned_until <= now());
$$;

revoke all on function public.current_app_role() from public, anon;
grant execute on function public.current_app_role() to authenticated;
