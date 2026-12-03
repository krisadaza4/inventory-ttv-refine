# แผน: ผังชั้นวางสินค้า (2D) และมุมมองโกดัง 3D (three.js)

อ้างอิงต้นแบบ: `../shelf-stock/shelf-plan.html` (ไฟล์เดี่ยว เก็บข้อมูลใน localStorage)
เป้าหมาย: ย้ายผังชั้นวางเข้ามาเป็นหน้าหนึ่งในแอป ใช้ข้อมูลชุดเดียวกับสินค้าในระบบ ทุกเครื่องเห็นตรงกัน แล้วต่อยอดเป็นมุมมอง 3D และวิเคราะห์ข้อมูล

---

> **สถานะ (2026-12-03):** ผู้ใช้เลือกค่าแนะนำ D1–D7 ทั้งหมด · เฟส 1 ขึ้นใช้งานแล้ว (v1.24.0) · เฟส 2 เขียนโค้ดเสร็จ (v1.25.0) ต้องรัน `supabase/migration_shelf_3d.sql` ก่อน deploy
> ต่างจากแผน เฟส 1: ยังไม่ได้เพิ่มหัวข้อ "ตำแหน่งในผัง" ใน ProductDialog (ใช้ปุ่มรหัสช่องในตารางสินค้า → เปิดผังแทน) · ปุ่ม "ส่งออกไปแอป" เพิ่มใน shelf-plan.html แล้ว
> ต่างจากแผน เฟส 2: จัดตำแหน่งโซนด้วยปุ่มลูกศร/หมุนในมุมมอง 3D (ไม่ได้ทำหน้าแปลนแบบลากวาง) โซนที่ยังไม่ตั้งเรียงเป็นแถวอัตโนมัติ · ขนาดช่องคงที่ทุกโซน (`BAY` ใน `src/lib/shelf3d.js`) · ฟังก์ชันล้วนอยู่ที่ `src/lib/shelf3d.js` และ `src/lib/shelfAnalytics.js` ฉากอยู่ที่ `src/components/shelf3d/scene.js` (รวม picking/กล้องไว้ในไฟล์เดียว) · RPC ชื่อ `shelf_movement_stats` · ยังไม่มีมุมมอง "เดินในทางเดิน" (มีมุมเอียง / มุมบน / หน้าช่องที่เลือก)

## 0. เรื่องที่ต้องตัดสินใจก่อนเริ่ม (มีค่าแนะนำให้แล้ว)

| # | คำถาม | ค่าแนะนำ |
|---|---|---|
| D1 | ช่องหนึ่งวางสินค้าได้กี่ตัว | **หลายตัวได้** แสดงตัวแรกเป็นหลัก ที่เหลือแสดงเป็น "+2" (ผังเดิมได้แค่ตัวเดียว แต่ของจริงมักมีช่องรวม) |
| D2 | จำนวนในแต่ละช่อง | **ใส่หรือไม่ใส่ก็ได้** ถ้าไม่ใส่ ผังแสดงยอดคงเหลือรวมจากระบบ ถ้าใส่ ระบบเตือนเมื่อผลรวมทุกช่องไม่เท่ากับยอดคงเหลือ |
| D3 | ใครแก้ผังได้ | **แก้โครงผัง (โซน/คอลัมน์/ชั้น/สี/ชื่อ): Developer และ Store/QC** · **วาง/ย้ายสินค้าในช่อง: Developer, Store/QC และพนักงาน** · บทบาทอื่นดูอย่างเดียว |
| D4 | ฟีเจอร์ "ลากย้ายคอลัมน์" ของผังเดิม | **ตัดออก** เพราะเปลี่ยนรหัสช่องทั้งโซน เปลี่ยนเป็นปุ่ม "ย้ายสินค้าไปช่องอื่น" แทน |
| D5 | ช่อง `products.location` เดิม (ข้อความอิสระ เช่น "แลค A4") | **เก็บไว้เป็นหมายเหตุ** ช่องไหนแปลงเป็นรหัส `A-01-6` ได้ก็นำเข้าผังอัตโนมัติ ที่เหลือทำรายงานให้จัดวางเอง |
| D6 | ข้อมูลที่กรอกไว้ใน shelf-plan.html แล้ว | **มีปุ่มนำเข้าครั้งเดียว** จับคู่ชื่อในผังกับ SKU/ชื่อสินค้า แสดงรายการที่จับคู่ไม่ได้ก่อนยืนยัน |
| D7 | จำนวนโซน | เริ่มที่ A–F เหมือนเดิม แต่ **เพิ่ม/ลบโซนได้** (ไม่ฝังตายตัวในโค้ด) |

---

## เฟส 1: หน้าผังชั้นวาง 2D ในแอป (v1.24.0)

### 1.1 ฐานข้อมูล — ไฟล์ `supabase/migration_shelf_map.sql` (รันซ้ำได้)

```sql
-- โซน (แทน cfg ใน localStorage)
create table if not exists public.rack_zones (
  code        text primary key check (code ~ '^[A-Z]{1,2}$'),
  name        text,                       -- ชื่อแสดง เช่น "โซน A หน้าร้าน"
  cols        int  not null default 12 check (cols between 1 and 60),
  levels      int  not null default 6  check (levels between 1 and 12),
  gap_after   int[] not null default '{}', -- คอลัมน์ที่มีทางเดินคั่นหลังจากนั้น (แทน grp/off/gaps)
  sort_order  int  not null default 0,
  -- เผื่อเฟส 2 (ตำแหน่งในโกดัง หน่วยเมตร)
  floor_x     numeric, floor_y numeric, rotation_deg numeric default 0,
  updated_at  timestamptz not null default now()
);

-- ช่องที่ถูกตั้งค่าเป็นพิเศษเท่านั้น (ชื่อเอง / สีเอง / ลบออกจากผัง) — ช่องปกติไม่ต้องมีแถว
create table if not exists public.rack_cells (
  zone_code text not null references public.rack_zones(code) on update cascade on delete cascade,
  col       int  not null,
  level     int  not null,
  label     text,           -- แทน rack-labels-v1
  color     text,           -- 'h:200' หรือ 'gray' แทน rack-colors-v1
  removed   boolean not null default false,
  primary key (zone_code, col, level)
);

-- สินค้าอยู่ช่องไหน (หนึ่งสินค้าอยู่ได้หลายช่อง หนึ่งช่องมีได้หลายสินค้า)
create table if not exists public.product_placements (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products(id) on delete cascade,
  zone_code   text not null references public.rack_zones(code) on update cascade on delete restrict,
  col         int  not null,
  level       int  not null,
  qty         numeric(12,2) check (qty is null or qty >= 0), -- ไม่บังคับ (D2)
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  unique (product_id, zone_code, col, level)
);
create index if not exists product_placements_cell on public.product_placements (zone_code, col, level);
```

**RLS**
- ทั้ง 3 ตาราง: `select` ได้ทุกคนที่ล็อกอิน
- `rack_zones`, `rack_cells`: insert/update/delete เฉพาะ `current_app_role() in ('admin','store_qc')`
- `product_placements`: insert/update/delete เฉพาะ `('admin','store_qc','staff')`
- ลดคอลัมน์/ชั้นของโซน: ทำผ่าน RPC `resize_zone(code, cols, levels)` ที่ปฏิเสธถ้ายังมีสินค้าในแถว/ชั้นที่จะถูกตัด (ย้ายกฎจาก `resize()` ในผังเดิมไปไว้ฝั่งฐานข้อมูล)
- seed โซน A–F ขนาด 12×6 ถ้ายังไม่มี

### 1.2 โค้ดส่วน logic — `src/lib/shelf.js` (+ `shelf.test.js`)

ฟังก์ชันล้วน ไม่แตะ UI ทดสอบได้ด้วย vitest:
- `formatCellCode(zone, col, level)` → `"A-01-6"` · `parseCellCode(text)` → `{zone, col, level}` หรือ `null` (รับ `a-1-6`, `A01-6`, `A-01-06` ได้)
- `parseLegacyLocation(text)` → พยายามแปลงค่าเก่าเช่น `"แลค A4"`, `"A-01-6"` ถ้าไม่แน่ใจคืน `null`
- `buildGridColumns(zone)` → ตำแหน่งคอลัมน์และช่องทางเดิน (แทน `gapSet` + `pos[]`)
- `groupPlacementsByCell(placements)` / `groupPlacementsByProduct(placements)`
- `placementMismatch(product, placements)` → ผลรวม qty ต่างจาก on_hand เท่าไร (เมื่อมีการใส่ qty)
- `summarizeShelf(products, placements, query)` → ข้อมูลตาราง "สรุปทั้งหมด" (แทน `renderSum`)
- `cellHue(name)` → สีอัตโนมัติจากชื่อ (ย้ายจาก `hue()`)
- `matchLegacyPlan(localStorageJson, products)` → จับคู่ข้อมูลผังเดิมกับสินค้า คืน `{matched, unmatched}`

### 1.3 Repository — เพิ่มใน `src/lib/repositories.js`

- `listShelfLayout()` → `{zones, cells}`
- `saveZone(zone)`, `resizeZone(code, cols, levels)` (RPC), `deleteZone(code)`
- `saveCell({zone_code, col, level, label, color, removed})` (upsert; ถ้าค่าทั้งหมดว่างให้ลบแถว)
- `listPlacements()`
- `upsertPlacement({product_id, zone_code, col, level, qty})`, `removePlacement(id)`
- `movePlacement(id, toCell)` (ย้ายสินค้าไปช่องอื่น — แทน D4)
- `importPlacements(rows)` (batch สำหรับนำเข้าครั้งแรก, ใช้ `IMPORT_BATCH_SIZE` เดิม)

พร้อมเทสต์ใน `repositories.test.js` แบบเดียวกับฟังก์ชันอื่น

### 1.4 หน้าจอ

**เมนู** (`src/lib/menu.js`): เพิ่ม `PAGE.SHELF = 'shelf'` ในกลุ่ม "งานประจำวัน" ต่อจาก "สินค้าคงคลัง"
`{ page: PAGE.SHELF, label: 'ผังชั้นวาง', short: 'ผัง', icon: '▥' }` — ทุกบทบาทเห็น
โหลดแบบ `lazyPage` เหมือนหน้าอื่น

**คอมโพเนนต์ใหม่**
| ไฟล์ | หน้าที่ |
|---|---|
| `ShelfMapPage.jsx` | หน้าหลัก: แท็บโซน + แท็บ "สรุปทั้งหมด" + ช่องค้นหา + ปุ่มโหมดแก้ผัง |
| `ShelfGrid.jsx` | วาดผังของโซนที่เลือก (CSS grid แบบเดียวกับต้นแบบ ชั้นบนสุดอยู่บน) ไฮไลต์ช่องที่ค้นเจอ ใช้คีย์บอร์ดเลือกช่องได้ |
| `ShelfCellPanel.jsx` | แผงด้านขวา (มือถือเป็นแผ่นเลื่อนจากล่าง) แสดงรหัสช่อง ชื่อช่อง สินค้าในช่องพร้อมรูป/ยอดคงเหลือ ปุ่มเพิ่มสินค้า (ค้นหาจากระบบ ไม่พิมพ์ชื่อเอง) ใส่จำนวน ย้ายไปช่องอื่น เอาออก |
| `ShelfZoneSettings.jsx` | (โหมดแก้ผัง) ปรับคอลัมน์/ชั้น ตั้งทางเดิน (เว้น/ติด) ชื่อโซน เพิ่ม/ลบโซน ตั้งสี ชื่อช่อง ลบ/คืนช่อง |
| `ShelfSummary.jsx` | ตารางสรุปรวม: สินค้า · ยอดคงเหลือในระบบ · ผลรวมในผัง · จำนวนช่อง · ตำแหน่ง · เตือนเมื่อยอดไม่ตรง · ส่งออก Excel ด้วย `ExportButton` เดิม |
| `ShelfLegacyImport.jsx` | (โหมดแก้ผัง) นำเข้าจากผังเดิม/จากค่า location เก่า แสดงตัวอย่างก่อนยืนยัน |

**เชื่อมกับหน้าที่มีอยู่**
- `ProductTable.jsx`: บรรทัด "ที่เก็บ" แสดงรหัสช่องจากผังเป็นป้ายกดได้ → เปิดหน้าผังที่โซนนั้นและไฮไลต์ช่อง (ถ้ายังไม่มีในผังแต่มีค่า location เก่า ให้แสดงค่าเก่าแบบเดิม)
- `ProductDialog.jsx`: เพิ่มหัวข้อ "ตำแหน่งในผัง" ดู/แก้ได้จากหน้าสินค้า
- `App.jsx`: เพิ่ม state สำหรับ "เปิดผังที่ช่อง X" และส่ง `role` เพื่อซ่อนปุ่มแก้ไข

**ส่วนที่ทำตามต้นแบบ:** สีอัตโนมัติตามชื่อ, แถบเหลืองรหัสช่อง, ชั้น 1 สีอ่อน, โหมดมืด (ใช้ theme ของแอปแทนปุ่มแยก), ช่องที่ลบแสดงจางเส้นประ
**ส่วนที่ตัดหรือเปลี่ยน:** ลากย้ายคอลัมน์ (D4), กรอกชื่อสินค้าเอง, ปุ่มโหมดมืดแยกต่างหาก

### 1.5 นำข้อมูลเดิมเข้า
1. เพิ่มปุ่ม "ส่งออกข้อมูล (JSON)" ใน shelf-plan.html (แก้ไฟล์ต้นแบบเล็กน้อย) หรือคัดลอกคำสั่งให้วางใน Console
2. ในแอป: โหมดแก้ผัง → "นำเข้าจากผังเดิม" → วาง JSON → ระบบจับคู่ชื่อกับ SKU ก่อน แล้วจึงชื่อสินค้า → แสดงตาราง จับคู่ได้ / ไม่ได้ → ยืนยัน
3. "นำเข้าจาก location เก่า": ใช้ `parseLegacyLocation` กับสินค้าทุกตัว แสดงรายการที่แปลงไม่ได้ให้จัดการเอง

### 1.6 ทดสอบและออกเวอร์ชัน
- `npm test` (shelf.test.js, repositories.test.js) + `npm run lint` + `npm run build`
- รันใน preview: สร้างผัง วางสินค้า ค้นหา ไฮไลต์ สลับโซน มือถือ (375px) โหมดมืด บทบาทดูอย่างเดียวไม่เห็นปุ่มแก้
- รัน migration ใน Supabase SQL Editor (ผู้ใช้รันเอง) แล้วตรวจ RLS ด้วยบัญชี staff / manager
- เพิ่มหัวข้อ v1.24.0 ใน CHANGELOG.md และเปลี่ยนเลขใน package.json

---

## เฟส 2: มุมมองโกดัง 3D + วิเคราะห์ (v1.25.0)

### 2.1 เทคโนโลยี
- `three` อย่างเดียว (ไม่ใช้ react-three-fiber เพื่อให้เบาและควบคุมง่าย) + `OrbitControls`, `CSS2DRenderer` จาก `three/addons`
- โหลดเฉพาะตอนเปิดมุมมอง 3D (dynamic import) — ไม่กระทบความเร็วหน้าอื่น
- ถ้าเครื่องไม่รองรับ WebGL → แสดงข้อความและกลับไปผัง 2D

### 2.2 ข้อมูลเพิ่ม
- จัดวางโซนในโกดัง: ใช้ `floor_x`, `floor_y`, `rotation_deg` ใน `rack_zones` (เตรียมไว้ตั้งแต่เฟส 1) + หน้าตั้งค่าแบบลากวางโซนบนแปลนมุมบน (2D) ใส่ขนาดช่อง (กว้าง/ลึก/สูงต่อชั้น) ค่าเริ่มต้นเดียวกันทุกโซน
- RPC `movement_stats(p_from date)` → นับจำนวนครั้ง/จำนวนชิ้นเบิกออกต่อสินค้าในช่วงเวลา (คำนวณฝั่งฐานข้อมูล ไม่ดึงประวัติทั้งหมดมาที่เครื่อง)

### 2.3 ฉาก 3D — `src/components/shelf3d/`
| ไฟล์ | หน้าที่ |
|---|---|
| `Warehouse3DView.jsx` | ห่อ canvas ใน React, จัดการ resize, dispose ทรัพยากรเมื่อออกจากหน้า |
| `scene.js` | สร้างพื้น, โครงแร็ค (เสา/คาน), กล่องสินค้าด้วย `InstancedMesh` ชุดเดียว (~2,000 ช่องยังลื่น), แสง |
| `colorModes.js` | ฟังก์ชันล้วน (ทดสอบได้) แปลงข้อมูล → สีต่อช่องตามโหมด |
| `picking.js` | Raycaster คลิก/แตะช่อง → เปิด `ShelfCellPanel` ตัวเดียวกับเฟส 1 |
| `camera.js` | บินไปยังช่อง/โซนเมื่อค้นหา, มุมมองสำเร็จรูป (มุมบน / มุมเอียง / เดินในทางเดิน) |

ป้ายชื่อโซนและรหัสช่องที่เลือก: HTML ซ้อนทับด้วย `CSS2DRenderer` (ภาษาไทยคมชัด)

### 2.4 โหมดสี / การวิเคราะห์
1. **ตามสินค้า** — สีเดียวกับผัง 2D
2. **ความถี่การหยิบ (heatmap)** — จาก `movement_stats` ช่วง 30/90 วัน
3. **สต็อกต่ำ** — แดงเมื่อ on_hand ≤ reorder_point, เทาเมื่อหมด
4. **ช่องว่าง / ยอดไม่ตรง** — หาที่ว่างและช่องที่ต้องตรวจนับ

**แผงสถิติข้างฉาก**
- อัตราการใช้ช่องต่อโซน (ใช้/ทั้งหมด)
- สินค้าขายเร็ว 10 อันดับและอยู่ชั้นไหน
- **คำแนะนำจัดวาง:** สินค้าขายเร็วที่อยู่ชั้นบนสุด/ล่างสุด → แนะนำย้ายมาชั้นหยิบง่าย (ชั้น 2–4) และสินค้าขายช้าที่กินชั้นหยิบง่าย
- ส่งออกรายงานเป็น Excel

### 2.5 ทดสอบ
- เทสต์ `colorModes.js` และคำแนะนำจัดวาง
- ตรวจใน preview: FPS บนมือถือ (เป้าหมาย ≥ 30), หน่วยความจำไม่รั่วเมื่อสลับหน้าไปมา, คลิกช่องใน 3D เปิดแผงเดียวกับ 2D

---

## ลำดับงานและขนาดงานโดยประมาณ

| ลำดับ | งาน | ขนาด |
|---|---|---|
| 1 | migration + RLS + seed | เล็ก |
| 2 | `shelf.js` + เทสต์ | เล็ก–กลาง |
| 3 | repository + เทสต์ | เล็ก |
| 4 | ShelfMapPage / Grid / CellPanel (ดู + วางสินค้า) | กลาง |
| 5 | โหมดแก้ผัง (ZoneSettings) | กลาง |
| 6 | สรุปรวม + เชื่อม ProductTable / ProductDialog | เล็ก–กลาง |
| 7 | นำเข้าข้อมูลเดิม | เล็ก |
| 8 | ทดสอบ + CHANGELOG + ออก v1.24.0 | เล็ก |
| 9 | (เฟส 2) แปลนโกดัง + RPC สถิติ | กลาง |
| 10 | (เฟส 2) ฉาก 3D + picking + กล้อง | กลาง–ใหญ่ |
| 11 | (เฟส 2) โหมดสี + แผงสถิติ + คำแนะนำ | กลาง |

เฟส 1 ใช้งานได้จริงทันทีหลังข้อ 8 · เฟส 2 เริ่มได้เมื่อมีข้อมูลในผังพอสมควรแล้ว

## ความเสี่ยง
- **ข้อมูลผังไม่ถูกอัปเดต** เมื่อรับเข้า/เบิกออก: เฟส 1 ไม่บังคับให้เลือกช่องตอนรับ/เบิก (ทำทีหลังได้ถ้าต้องการ) — ใช้คำเตือน "ยอดไม่ตรง" ช่วยตรวจ
- **ค่า location เก่าหลายรูปแบบ** แปลงอัตโนมัติไม่ครบ → มีรายงานให้จัดการเอง
- **แก้ผังพร้อมกันหลายเครื่อง:** บันทึกทับกันได้ (ใครบันทึกหลังสุดชนะ) โหลดใหม่เมื่อกลับมาที่แท็บเหมือนหน้าอื่น
