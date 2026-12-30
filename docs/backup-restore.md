# สำรองข้อมูลอัตโนมัติ และการกู้คืน

> เริ่มใช้ v1.29.0 (2026-12-08) · ไฟล์ที่เกี่ยวข้อง: `supabase/migration_auto_backup.sql`, `supabase/functions/daily-backup/`, `src/lib/autoBackup.js`, `src/components/AutoBackupDialog.jsx`

## การทำงาน

```mermaid
flowchart LR
  CRON["pg_cron<br/>ทุกวัน 11:00 UTC = 18:00 ไทย"] -- "net.http_post + token จาก Vault" --> FN["Edge Function<br/>daily-backup"]
  FN -- "service role: อ่านทุกตาราง" --> DB[("Postgres")]
  FN -- "JSON บีบอัด (.json.gz)" --> B[("Storage<br/>bucket backups (ส่วนตัว)")]
  FN -- "อ่านไฟล์กลับมาตรวจจำนวนแถว" --> B
  FN -- "บันทึกผล" --> LOG["backup_log"]
  APP["หน้าจัดการสินค้า<br/>ไฟล์สำรองอัตโนมัติ"] -- "signed URL 60 วินาที" --> B
  APP -- "สถานะล่าสุด" --> LOG
```

| ชั้น | path | เขียนเมื่อ | เก็บ |
|---|---|---|---|
| รายวัน | `daily/YYYY-MM-DD.json.gz` | ทุกวัน | 14 ไฟล์ |
| รายสัปดาห์ | `weekly/YYYY-MM-DD.json.gz` | วันอาทิตย์ | 8 ไฟล์ |
| รายเดือน | `monthly/YYYY-MM.json.gz` | วันที่ 1 | 12 ไฟล์ |

ราคาทุน (`product_costs`, `product_cost_history`, `product_cost_lots`, `product_cost_lot_history`) แยกไปอยู่ bucket `cost-backups` ชั้นและจำนวนไฟล์เท่ากัน (v1.47.0, `supabase/migration_cost_backup.sql`)
เพราะ Store/QC ดาวน์โหลด bucket `backups` ได้ ห้ามย้ายตารางทุนไปรวมใน `TABLES` ใน `backup_log` และแอป path ขึ้นต้นด้วย `cost-` เช่น `cost-daily/2026-12-30.json.gz`

ถ้าชั้นไหนยังไม่มีไฟล์เลย (เช่น ตอนเพิ่งเริ่มใช้) ระบบเขียนชั้นนั้นทันทีโดยไม่ต้องรอวัน

**ความปลอดภัย**
- bucket `backups` เป็นแบบส่วนตัว อ่านได้เฉพาะ admin / store_qc ผ่าน signed URL ไม่มี policy เขียน (มีแต่ service role ที่เขียนได้)
- Edge Function deploy แบบ `verify_jwt = false` แต่ตรวจ header `x-backup-token` กับค่า `backup_cron_token` ใน Vault ผ่าน `backup_token_valid()` (เรียกได้เฉพาะ service role) คนนอกเรียกได้แค่ 401
- bucket `cost-backups` อ่านได้เฉพาะผู้ที่ผ่าน `can_view_costs()` (Developer, MD, ฝ่ายบัญชี)
- `backup_log` อ่านได้เฉพาะ admin / store_qc เขียนไม่ได้จากแอป

**สิ่งที่ไม่อยู่ในไฟล์สำรอง:** รูปสินค้า (bucket `product-images`) และบัญชีผู้ใช้ (`auth.users` จัดการใน Supabase Dashboard)
ทั้งสองอย่างมีสำเนาใน Google Drive ตั้งแต่ v1.31.0 ดู [disaster-recovery.md](disaster-recovery.md)

## สั่งสำรองทันที (ทดสอบ)

รันใน Supabase SQL Editor แล้วดูผลใน `backup_log`:

```sql
select net.http_post(
  url := 'https://pgzmfiuyhpgvnfypnvxx.supabase.co/functions/v1/daily-backup',
  headers := jsonb_build_object('Content-Type', 'application/json',
    'x-backup-token', (select decrypted_secret from vault.decrypted_secrets where name = 'backup_cron_token')),
  body := '{"trigger":"manual"}'::jsonb,
  timeout_milliseconds := 120000
);

select * from public.backup_log order by created_at desc limit 5;
```

## รูปแบบไฟล์

ไฟล์ `.json.gz` แตกออกเป็น JSON (Windows: 7-Zip, macOS/Linux: `gunzip`):

```json
{
  "format": "inventory-ttv-backup",
  "version": 1,
  "created_at": "2026-12-08T02:06:38.000Z",
  "row_counts": { "products": 617, "stock_movements": 944, "...": 0 },
  "tables": { "profiles": [ ... ], "products": [ ... ], "stock_movements": [ ... ] }
}
```

แต่ละตารางเป็นแถวทั้งหมด ทุกคอลัมน์ ชื่อคอลัมน์ตรงกับฐานข้อมูล

## กู้คืน

> ทำเฉพาะเมื่อข้อมูลเสียหายจริง และสำรองข้อมูลตอนนี้ไว้ก่อนเสมอ (สั่งสำรองทันทีตามด้านบน)

1. แตกไฟล์ `.json.gz` ที่ต้องการ ได้ไฟล์ JSON
2. ถ้าเป็น project ใหม่ ต้องสร้างบัญชีผู้ใช้ใน Authentication ให้ `id` ตรงกับ `profiles` เดิมก่อน (รายการเคลื่อนไหวอ้างถึงผู้บันทึก)
3. ใน SQL Editor วาง JSON ลงตัวแปร แล้วเติมทีละตารางตามลำดับในไฟล์ (`profiles` → `products` → `stock_movements` → ...) ตัวอย่าง:

```sql
-- ใส่เนื้อหา JSON ทั้งไฟล์ระหว่าง $json$ ... $json$
create temp table restore_file as select $json$ { ...วางเนื้อหาไฟล์... } $json$::jsonb as doc;

-- ตัวอย่างตาราง products: เพิ่มแถวที่หายไป (ไม่ทับแถวที่มีอยู่)
insert into public.products
select * from jsonb_populate_recordset(null::public.products, (select doc->'tables'->'products' from restore_file))
on conflict (id) do nothing;
```

ทำซ้ำกับตารางอื่น (เปลี่ยนชื่อตารางและ `on conflict` ตาม primary key) ถ้าต้องการให้ตรงกับไฟล์ทั้งหมด ให้ล้างตารางก่อนแล้วค่อยเติม — ปรึกษาผู้ดูแลระบบก่อนทุกครั้ง

**ราคาทุน:** กู้ตารางหลักให้เสร็จก่อน แล้วใช้ไฟล์ `cost-…` วันเดียวกัน เติม `product_costs` และ `product_cost_lots` ก่อน
จากนั้นล้างตารางประวัติ (trigger เพิ่งเขียนแถวใหม่ตอนเติม) แล้วเติม `product_cost_history` / `product_cost_lot_history` ด้วย `overriding system value` (`id` เป็น identity) — ยังไม่เคยซ้อม

**ทดสอบแล้ว (2026-12-08):** สำรองจริง 1 รอบ ไฟล์ 155 KB, จำนวนแถวในไฟล์ตรงกับฐานข้อมูลทุกตาราง (Edge Function ตรวจเองหลังเขียน) และเติม `products` 617 แถว / `stock_movements` 944 แถว ผ่าน `jsonb_populate_recordset` ลงตารางชั่วคราว ได้ข้อมูลตรงทุกแถว
