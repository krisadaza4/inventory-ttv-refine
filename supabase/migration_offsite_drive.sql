-- สำเนานอกระบบอัตโนมัติไป Google Drive (v1.31.0, 2026-12-10)
-- รันซ้ำได้ ต้อง deploy Edge Function supabase/functions/offsite-export ด้วย (verify_jwt = false ฟังก์ชันตรวจ token เอง)
--
-- การทำงาน: Google Apps Script (offsite/google-drive/Code.gs) รันในบัญชี Google ของบริษัททุกวัน 19:00 เวลาไทย
-- เรียก offsite-export ด้วย token ใน header x-offsite-token แล้วดาวน์โหลด
--   ไฟล์สำรองทุกชั้นที่ Drive ยังไม่มี (bucket backups), รูปสินค้าที่ยังไม่มี (bucket product-images), รายชื่อผู้ใช้
-- เก็บลงโฟลเดอร์ Drive (ไม่ลบไฟล์ใน Drive) แล้วรายงานผลกลับมาเก็บใน offsite_log
-- ดูขั้นตอนติดตั้งใน docs/disaster-recovery.md

-- 1) token ของ Apps Script (คนละค่ากับ backup_cron_token) -------------------------------------

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'offsite_export_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'offsite_export_token',
      'token ที่ Google Apps Script ส่งให้ Edge Function offsite-export');
  end if;
end
$$;

create or replace function public.offsite_token_valid(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_token) > 0 and p_token = (
    select s.decrypted_secret from vault.decrypted_secrets as s where s.name = 'offsite_export_token'
  ), false)
$$;

revoke all on function public.offsite_token_valid(text) from public, anon, authenticated;
grant execute on function public.offsite_token_valid(text) to service_role;

-- 2) รายการรูปสินค้าทั้งหมด (ชื่อ เวลาแก้ล่าสุด ขนาด) ให้ Edge Function เทียบกับที่มีใน Drive --------

create or replace function public.offsite_image_list()
returns table (path text, updated_at timestamptz, size bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, coalesce(o.updated_at, o.created_at), nullif(o.metadata->>'size', '')::bigint
  from storage.objects as o
  where o.bucket_id = 'product-images'
  order by o.name
$$;

revoke all on function public.offsite_image_list() from public, anon, authenticated;
grant execute on function public.offsite_image_list() to service_role;

-- 3) บันทึกผลการทำสำเนา ----------------------------------------------------------------------

create table if not exists public.offsite_log (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),
  status           text not null,
  backups_copied   integer not null default 0,
  images_copied    integer not null default 0,
  images_remaining integer not null default 0,
  error            text,
  constraint offsite_log_status_valid check (status in ('ok', 'partial', 'error'))
);

create index if not exists offsite_log_created_at_idx on public.offsite_log (created_at desc);

alter table public.offsite_log enable row level security;
revoke all on public.offsite_log from anon;
revoke insert, update, delete on public.offsite_log from authenticated;
grant select on public.offsite_log to authenticated;

drop policy if exists offsite_log_select_full_access on public.offsite_log;
create policy offsite_log_select_full_access on public.offsite_log
  for select to authenticated
  using ((select public.current_app_role()) in ('admin', 'store_qc'));

-- ดู token ไปใส่ใน Apps Script (รันใน SQL Editor เฉพาะตอนติดตั้ง):
-- select decrypted_secret from vault.decrypted_secrets where name = 'offsite_export_token';
