-- สำรองข้อมูลอัตโนมัติ (v1.29.0, 2026-12-08)
-- รันซ้ำได้ ต้อง deploy Edge Function supabase/functions/daily-backup ด้วย (verify_jwt = false ฟังก์ชันตรวจ token เอง)
--
-- การทำงาน: pg_cron เรียก Edge Function daily-backup ทุกวัน 11:00 UTC (18:00 เวลาไทย) ผ่าน pg_net
-- ฟังก์ชันดึงข้อมูลทุกตารางด้วย service role ทำเป็น JSON บีบอัด (.json.gz) เก็บใน bucket ส่วนตัว "backups"
--   daily/YYYY-MM-DD.json.gz   ทุกวัน            เก็บ 14 ไฟล์ล่าสุด
--   weekly/YYYY-MM-DD.json.gz  วันอาทิตย์         เก็บ 8 ไฟล์ล่าสุด
--   monthly/YYYY-MM.json.gz    วันที่ 1 ของเดือน   เก็บ 12 ไฟล์ล่าสุด
-- แล้วอ่านไฟล์กลับมาตรวจจำนวนแถว และจดผลลง backup_log
-- ดาวน์โหลดได้เฉพาะ Developer (admin) และ Store/QC จากหน้า "จัดการสินค้า" > "ไฟล์สำรองอัตโนมัติ"
-- ไม่สำรองรูปสินค้า (ไฟล์รูปมีต้นฉบับอยู่แล้ว)

-- 1) bucket ส่วนตัว --------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('backups', 'backups', false, 52428800, array['application/gzip'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- อ่าน (ดาวน์โหลดผ่าน signed URL) ได้เฉพาะ admin / store_qc ไม่มี policy เขียน: มีแต่ service role ที่เขียนได้
drop policy if exists backups_select_full_access on storage.objects;
create policy backups_select_full_access on storage.objects
  for select to authenticated
  using (bucket_id = 'backups' and (select public.current_app_role()) in ('admin', 'store_qc'));

-- 2) บันทึกผลการสำรอง --------------------------------------------------------------------------

create table if not exists public.backup_log (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  trigger     text not null default 'cron',
  status      text not null,
  tiers       text[] not null default '{}',
  paths       text[] not null default '{}',
  size_bytes  bigint,
  row_counts  jsonb,
  verified    boolean not null default false,
  error       text,
  constraint backup_log_status_valid check (status in ('ok', 'error')),
  constraint backup_log_trigger_valid check (trigger in ('cron', 'manual'))
);

create index if not exists backup_log_created_at_idx on public.backup_log (created_at desc);

alter table public.backup_log enable row level security;
revoke all on public.backup_log from anon;
revoke insert, update, delete on public.backup_log from authenticated;
grant select on public.backup_log to authenticated;

drop policy if exists backup_log_select_full_access on public.backup_log;
create policy backup_log_select_full_access on public.backup_log
  for select to authenticated
  using ((select public.current_app_role()) in ('admin', 'store_qc'));

-- 3) token ให้ตัวตั้งเวลาเรียกฟังก์ชัน (เก็บใน Vault ไม่อยู่ในโค้ด) ------------------------------

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'backup_cron_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'backup_cron_token',
      'token ที่ pg_cron ส่งให้ Edge Function daily-backup');
  end if;
end
$$;

-- Edge Function เรียกฟังก์ชันนี้ด้วย service role เพื่อตรวจ token ผู้ใช้ทั่วไปเรียกไม่ได้
create or replace function public.backup_token_valid(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_token) > 0 and p_token = (
    select s.decrypted_secret from vault.decrypted_secrets as s where s.name = 'backup_cron_token'
  ), false)
$$;

revoke all on function public.backup_token_valid(text) from public, anon, authenticated;
grant execute on function public.backup_token_valid(text) to service_role;

-- 4) ตัวตั้งเวลา ------------------------------------------------------------------------------

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- 11:00 UTC = 18:00 เวลาไทย
select cron.schedule(
  'daily-backup',
  '0 11 * * *',
  $job$
  select net.http_post(
    url := 'https://pgzmfiuyhpgvnfypnvxx.supabase.co/functions/v1/daily-backup',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-backup-token', (select s.decrypted_secret from vault.decrypted_secrets as s where s.name = 'backup_cron_token')
    ),
    body := '{"trigger":"cron"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);

-- ล้างประวัติการรันของ pg_cron ที่เก่ากว่า 30 วัน (ทุกวันอาทิตย์ 03:00 UTC) กันตารางโตเรื่อย ๆ
select cron.schedule(
  'cleanup-cron-history',
  '0 3 * * 0',
  $job$ delete from cron.job_run_details where end_time < now() - interval '30 days' $job$
);
