-- สำรองราคาทุนอัตโนมัติ (v1.47.0) รันหลัง migration_auto_backup.sql และ migration_product_costs.sql รันซ้ำได้
-- ต้อง deploy Edge Function daily-backup และ offsite-export ใหม่ด้วย (verify_jwt = false เหมือนเดิม)
--
-- แยก bucket จาก "backups" เพราะ Store/QC ดาวน์โหลด backups ได้ แต่ห้ามเห็นราคาทุน
-- path และจำนวนไฟล์ที่เก็บเหมือน backups (daily/ 14, weekly/ 8, monthly/ 12)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cost-backups', 'cost-backups', false, 52428800, array['application/gzip'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- อ่านได้เฉพาะผู้ที่เห็นราคาทุนอยู่แล้ว (Developer, MD, ฝ่ายบัญชี) ไม่มี policy เขียน: มีแต่ service role ที่เขียนได้
drop policy if exists cost_backups_select on storage.objects;
create policy cost_backups_select on storage.objects
  for select to authenticated
  using (bucket_id = 'cost-backups' and (select public.can_view_costs()));
