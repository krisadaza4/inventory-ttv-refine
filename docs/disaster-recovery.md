# แผนรับมือเมื่อ Vercel / Supabase ใช้งานไม่ได้

> เขียนเมื่อ 2026-12-10 (v1.31.0) · เกี่ยวข้อง: [backup-restore.md](backup-restore.md), [system-diagram.md](system-diagram.md),
> `supabase/migration_offsite_drive.sql`, `supabase/functions/offsite-export/`, `offsite/google-drive/`

## ระบบนี้พึ่งอะไรบ้าง

| ส่วน | อยู่ที่ | ถ้าหาย |
|---|---|---|
| หน้าเว็บ (ไฟล์ static จาก `npm run build`) | Vercel (deploy จาก GitHub `krisadaza4/inventory-ttv-refine`) | สร้างใหม่จาก GitHub ได้ทุกเมื่อ ไม่มีข้อมูลอยู่ในนี้ |
| ข้อมูลทั้งหมด, บัญชีผู้ใช้, รูปสินค้า | Supabase project `pgzmfiuyhpgvnfypnvxx` (us-east-1) | กู้จากสำเนาใน Google Drive |
| สำเนานอกระบบ | Google Drive บริษัท โฟลเดอร์ `TTV-Stock Backup` | สร้างใหม่ได้จาก Supabase |

**ข้อควรรู้:** Supabase org นี้สร้างผ่าน Vercel Marketplace (`vercel_icfg_...`) บัญชีและการเรียกเก็บเงินผูกกับ Vercel
ถ้าบัญชี Vercel มีปัญหา (ถูกระงับ, ลืมรหัส, เลิกใช้) อาจเข้า Supabase ไม่ได้ด้วย ควรให้เจ้าของบัญชีลองเข้า supabase.com/dashboard
ด้วยตัวเองให้ได้ และพิจารณาย้ายโปรเจกต์ไป org ของ Supabase โดยตรงในอนาคต

## สำเนาอัตโนมัติที่มีอยู่

```mermaid
flowchart LR
  CRON["pg_cron 18:00"] --> FN1["Edge Function daily-backup"] --> B[("bucket backups<br/>รายวัน 14 · รายสัปดาห์ 8 · รายเดือน 12")]
  GAS["Google Apps Script<br/>บัญชีบริษัท ทุกวัน 19:00"] -- "x-offsite-token" --> FN2["Edge Function offsite-export"]
  FN2 -- "ลิงก์ดาวน์โหลด 15 นาที" --> B
  FN2 --> IMG[("bucket product-images")]
  FN2 --> AU["auth.users (id, อีเมล)"]
  GAS --> GD[("Google Drive<br/>TTV-Stock Backup")]
  GAS -- "report" --> LOG["offsite_log → แอปแสดงสถานะ"]
```

โฟลเดอร์ใน Drive (ไม่ลบอะไรเลย เก็บถาวร ไฟล์ฐานข้อมูลวันละ ~160 KB รูปทั้งหมด ~50 MB):

```
TTV-Stock Backup/
  database/daily/2026-12-10.json.gz   ← ไฟล์เดียวกับ bucket backups
  database/weekly/...  database/monthly/...
  database/cost-daily/...  cost-weekly/...  cost-monthly/...  ← ราคาทุน (ข้อมูลลับ แชร์โฟลเดอร์นี้เฉพาะผู้ที่เห็นทุนได้)
  images/<product-id>__<timestamp>.jpg  ← path ใน bucket แทน / ด้วย __ (รูปที่ถูกแทนที่ เก็บเป็น .old-<เวลา>)
  users/users-latest.json              ← id + อีเมลผู้ใช้ ไม่มีรหัสผ่าน
```

ข้อมูลที่อาจหายได้มากที่สุดเมื่อ Supabase หายทั้งหมด: **ไม่เกิน 1 วัน** (ตั้งแต่ 18:00 ครั้งล่าสุด)

### ติดตั้งสำเนา Google Drive (ทำครั้งเดียว ใช้บัญชี Google ของบริษัท)

1. Supabase Dashboard > SQL Editor รัน (ฝั่งฐานข้อมูลและ Edge Function ติดตั้งไว้แล้วเมื่อ 2026-12-10):
   ```sql
   select decrypted_secret from vault.decrypted_secrets where name = 'offsite_export_token';
   ```
   คัดลอกค่าไว้ (ห้ามส่งในแชตหรืออีเมล)
2. เข้า https://script.google.com ด้วยบัญชีบริษัท > **New project** ตั้งชื่อ `TTV-Stock Offsite Backup`
3. ลบโค้ดเดิมใน `Code.gs` แล้ววางเนื้อหา `offsite/google-drive/Code.gs`
4. Project Settings (รูปเฟือง) > ติ๊ก **Show "appsscript.json" manifest file** > กลับไปหน้า Editor เปิด `appsscript.json` วางเนื้อหา `offsite/google-drive/appsscript.json`
5. Project Settings > **Script Properties** > Add
   - `ENDPOINT` = `https://pgzmfiuyhpgvnfypnvxx.supabase.co/functions/v1/offsite-export`
   - `TOKEN` = ค่าจากข้อ 1
6. Editor > เลือกฟังก์ชัน `setup` > **Run** > อนุญาตสิทธิ์ (Drive, เชื่อมต่อภายนอก, ตั้งเวลา)
   - รอบแรกคัดลอกรูป ~600 รูป ถ้าไม่เสร็จใน 4.5 นาที สคริปต์ตั้งรอบต่อเองอีก 1 นาที จนครบ
7. ตรวจ: ใน Drive มีโฟลเดอร์ `TTV-Stock Backup` และในแอป หน้าจัดการสินค้า > "ไฟล์สำรองอัตโนมัติ" แสดง "ทำสำเนาไป Google Drive ล่าสุด …"

หลังติดตั้ง แอปเลิกเตือนให้ดาวน์โหลดเองเดือนละครั้ง แต่จะแจ้งบนหน้าจัดการสินค้าเมื่อสำเนาล้มเหลว หรือไม่ได้ทำงานเกิน 54 ชั่วโมง
Google จะส่งอีเมลแจ้งเจ้าของสคริปต์ด้วยเมื่อรอบตั้งเวลาล้มเหลว

**เปลี่ยน token** (เช่น สงสัยว่าหลุด): SQL Editor รัน
`select vault.update_secret((select id from vault.secrets where name = 'offsite_export_token'), encode(extensions.gen_random_bytes(32), 'hex'));`
แล้วอัปเดต `TOKEN` ใน Script Properties

---

## สถานการณ์ A — Vercel ล่ม / ปิดบัญชี (Supabase ปกติ)

ข้อมูลไม่หาย แค่เปิดหน้าเว็บไม่ได้

**แก้ขัดทันที (5 นาที)** บนคอมในร้านที่มีโค้ดและ Node.js:
```powershell
cd C:\Users\DESKTOP\Documents\MarkDown\TTV-Stock\inventory-ttv
git pull
npm install
npm run build
npx vite preview --host --port 4173
```
เครื่องอื่นในวง LAN เปิด `http://<IP เครื่องนี้>:4173` (ไฟล์ `.env.local` ต้องมี `VITE_SUPABASE_URL` และ `VITE_SUPABASE_PUBLISHABLE_KEY`)

**ย้ายถาวร — Cloudflare Pages (ฟรี)** แนะนำให้ตั้งไว้ล่วงหน้าเป็นเว็บสำรอง:
1. สมัคร/เข้า dash.cloudflare.com > Workers & Pages > Create > Pages > Connect to Git > เลือก repo `inventory-ttv-refine` branch `main`
2. Build command `npm run build` · Output directory `dist` · Root directory `/` (ถ้า repo มีโฟลเดอร์ย่อย ใส่ path ของ inventory-ttv)
3. Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (ค่าเดียวกับใน Vercel เป็นค่าสาธารณะ) และ `NODE_VERSION` = `22` ขึ้นไป
4. ได้ URL `https://<ชื่อ>.pages.dev` แจ้งพนักงานให้ใช้ลิงก์นี้แทน
   - แอปไม่มี routing แบบ path จึงไม่ต้องตั้ง redirect, `version.json` ใช้ commit SHA ของ Cloudflare (`CF_PAGES_COMMIT_SHA`) ได้เอง
   - Supabase Auth ไม่ต้องตั้งค่าเพิ่ม (ใช้อีเมล + รหัสผ่าน ไม่มีลิงก์ redirect)

## สถานการณ์ B — Supabase ล่มชั่วคราว (เป็นชั่วโมง)

เช็กสถานะที่ status.supabase.com แอปใช้ไม่ได้ทั้งหมดจนกว่าจะกลับมา
- จดรับเข้า/เบิกออกลงกระดาษหรือ Excel (SKU, จำนวน, เวลา, ผู้ทำ) PDF ออเดอร์ออนไลน์เก็บใน `daily-withdraw/` ตามปกติ
- ดูยอดคงเหลือล่าสุด: ไฟล์ใน Drive `database/daily/` (เมื่อวาน 18:00) หรือไฟล์ Excel ใน `backup/`
- ระบบกลับมา: บันทึกย้อนหลังผ่านแอป (รับเข้าทีละหลายรายการ / เบิกจาก PDF ระบบกันออเดอร์ซ้ำให้)

**โปรเจกต์ถูกพัก (paused)**: แผนฟรีพักโปรเจกต์อัตโนมัติถ้าไม่มีการใช้งาน ~7 วัน (เช่น หยุดยาว) เข้า Dashboard กด **Restore** รอ ~5 นาที ข้อมูลไม่หาย

## สถานการณ์ C — โปรเจกต์ Supabase หาย / บัญชีถูกปิด / Supabase เลิกให้บริการ

ใช้สำเนาใน Google Drive สร้างระบบใหม่ ใช้เวลาประมาณ 2–4 ชั่วโมง

1. **สร้างฐานข้อมูลใหม่** อย่างใดอย่างหนึ่ง
   - Supabase project ใหม่ (supabase.com บัญชีใหม่ได้) — เร็วที่สุด
   - self-host Supabase (Docker, https://supabase.com/docs/guides/self-hosting) — ไม่พึ่งบริษัท Supabase โค้ดแอปไม่ต้องแก้
2. **สร้างโครงสร้าง** SQL Editor รันตามลำดับ (เรียงตามวันที่เพิ่มเข้า repo):
   `schema.sql` → `migration_product_images` → `migration_product_location` → `migration_monthly_sales` →
   `migration_product_avg_sales` → `migration_repair` → `migration_legacy_sku` → `migration_warehouses` →
   `migration_roles` → `migration_batch_issue` → `migration_pdf_issue` → `migration_bundles` →
   `migration_delete_products` → `migration_shelf_map` → `migration_shelf_3d` → `migration_shelf_rack_direction` →
   `migration_shelf_floor` → `migration_auto_backup` → `migration_shelf_colors` → `migration_offsite_drive` → ไฟล์ที่เพิ่มหลัง v1.31.0 (ดูลำดับจาก `git log --reverse --diff-filter=A -- supabase`)
   โดย `migration_cost_backup` ต้องอยู่หลัง `migration_product_costs`
   - ใน `migration_auto_backup.sql` แก้ URL `pgzmfiuyhpgvnfypnvxx` เป็น ref ของโปรเจกต์ใหม่ก่อนรัน
   - **ยังไม่เคยซ้อมรันครบชุดบนโปรเจกต์ว่าง** ถ้าไฟล์ไหน error ให้แก้ตามข้อความแล้วรันต่อ (ทุกไฟล์รันซ้ำได้)
   - อย่ารัน `reset_products.sql`, `add_user.sql`, `rls_check*.sql` ในขั้นนี้
3. **สร้างบัญชีผู้ใช้ให้ id เดิม** จาก Drive `users/users-latest.json` (`profiles` และประวัติอ้าง id ผู้ใช้)
   ใช้ Admin API ระบุ `id` ได้ เช่น รันด้วย Node ในเครื่อง (ใช้ service role key ของโปรเจกต์ใหม่ ห้าม commit):
   ```js
   // restore-users.mjs  ใช้: node restore-users.mjs users-latest.json
   import { readFileSync } from 'node:fs'
   import { createClient } from '@supabase/supabase-js'
   const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
   const { users } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
   for (const u of users) {
     const { error } = await db.auth.admin.createUser({
       id: u.id, email: u.email, email_confirm: true, user_metadata: u.user_metadata,
       password: crypto.randomUUID(), // รหัสชั่วคราว แล้วตั้งรหัสใหม่ให้แต่ละคนใน Dashboard
     })
     console.log(u.email, error ? error.message : 'ok')
   }
   ```
   (ยังไม่ได้ทดสอบในการซ้อม — ถ้าเวอร์ชันที่ใช้ไม่รับ `id` ให้สร้างใน Dashboard แล้วใช้ SQL เปลี่ยน id ใน `profiles` ให้ตรง)
4. **เติมข้อมูล** แตกไฟล์ล่าสุดจาก Drive `database/daily/` แล้วทำตาม [backup-restore.md](backup-restore.md) หัวข้อ "กู้คืน"
   เติมทีละตารางตามลำดับใน `row_counts` ของไฟล์ แล้วเทียบจำนวนแถวกับ `row_counts`
5. **รูปสินค้า** สร้าง bucket แล้วอัปโหลดไฟล์จาก Drive `images/` กลับเป็น path เดิม (เปลี่ยน `__` กลับเป็น `/`
   ข้ามไฟล์ `.old-*`) ผ่าน Dashboard > Storage หรือสคริปต์ `storage.from('product-images').upload(path, file)`
6. **ระบบสำรองอัตโนมัติ** deploy Edge Functions `daily-backup` และ `offsite-export` (verify_jwt ปิด) แล้วอัปเดต
   `ENDPOINT`/`TOKEN` ใน Apps Script
7. **ชี้หน้าเว็บไปที่โปรเจกต์ใหม่** เปลี่ยน `VITE_SUPABASE_URL` และ `VITE_SUPABASE_PUBLISHABLE_KEY` ใน Vercel / Cloudflare
   Pages แล้ว deploy ใหม่ (Vercel ที่ใช้ Supabase integration ต้องถอด integration เดิมออกก่อน)
8. **ตรวจ** เข้าสู่ระบบแต่ละบทบาท, ยอดคงเหลือสินค้าตัวอย่างตรงกับ Excel ล่าสุด, รูปแสดง, รัน `rls_check.sql`

## สถานการณ์ D — ทั้ง Vercel และ Supabase ใช้ไม่ได้

ทำ C แล้วเปิดหน้าเว็บด้วยวิธีของ A ต้องมีอย่างน้อย: โค้ด (GitHub หรือโฟลเดอร์ในเครื่องนี้) + โฟลเดอร์ `TTV-Stock Backup` ใน Drive

---

## ซ้อมกู้คืน (แนะนำปีละ 1–2 ครั้ง)

ยังไม่ได้ซ้อม (2026-12-10 เลือกเลื่อนไว้ก่อน) ขั้นตอน:
1. สร้าง Supabase project ว่างชื่อ `ttv-restore-drill` (แผนฟรี $0)
2. ทำสถานการณ์ C ข้อ 2–5 ด้วยไฟล์จาก Google Drive จริง จดเวลาที่ใช้และไฟล์ที่ error แล้วแก้ไฟล์ migration ใน repo
3. รัน `npm run dev` โดยชี้ `.env.local` ไปโปรเจกต์ซ้อม ลองเข้าสู่ระบบและเปิดหน้าหลัก
4. พักหรือลบโปรเจกต์ซ้อม แล้วบันทึกผลไว้ท้ายไฟล์นี้

## ตรวจประจำ

| ความถี่ | ทำอะไร |
|---|---|
| อัตโนมัติ | แอปแจ้งที่หน้าจัดการสินค้าเมื่อสำรอง 18:00 หรือสำเนา Drive 19:00 ล้มเหลว |
| เดือนละครั้ง | เปิด Drive `TTV-Stock Backup/database/daily/` ดูว่ามีไฟล์ของเมื่อวาน |
| เมื่อมี migration ใหม่ | เพิ่มชื่อไฟล์ในรายการลำดับของสถานการณ์ C ข้อ 2 และเพิ่มตารางใหม่ใน `TABLES` ของ `daily-backup/plan.js` |
