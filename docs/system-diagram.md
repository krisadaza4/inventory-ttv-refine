# แผนผังระบบ TTV Stock (inventory-ttv)

> อ้างอิงโค้ดเวอร์ชัน v1.29.0 (2026-12-08) · เขียนเมื่อ 2026-12-08
> ดูภาพแผนผังได้ใน VS Code (ติดตั้ง Markdown Preview Mermaid) หรือบน GitHub ซึ่งแสดง Mermaid ให้เอง

---

## 1. ภาพรวมสถาปัตยกรรม

แอปเป็น **SPA (React 19 + Vite)** ไม่มีเซิร์ฟเวอร์ของตัวเอง เบราว์เซอร์คุยกับ **Supabase** โดยตรง
กฎสิทธิ์ทั้งหมดตรวจซ้ำที่ฐานข้อมูลด้วย **RLS + ฟังก์ชัน RPC** (โค้ดฝั่งแอปแค่ซ่อนปุ่ม)

```mermaid
flowchart LR
  subgraph Users["ผู้ใช้ (เบราว์เซอร์ คอม / มือถือ)"]
    U1["Developer / Store-QC<br/>ทำได้ทุกอย่าง"]
    U2["พนักงาน (staff)<br/>รับเข้า-เบิกออก-ซ่อม"]
    U3["Manager / Marketing / บัญชี<br/>ดูอย่างเดียว"]
    SC["เครื่องสแกนบาร์โค้ด<br/>(ทำงานเหมือนคีย์บอร์ด)"]
  end

  subgraph Dev["พัฒนา"]
    GH["GitHub<br/>krisadaza4/inventory-ttv-refine"]
  end

  subgraph Vercel["Vercel (โฮสต์ไฟล์ static)"]
    WEB["inventory-ttv-refine.vercel.app<br/>index.html + assets JS/CSS"]
    MAN["manual.html<br/>คู่มือ (ไม่ต้องเข้าสู่ระบบ)"]
    VER["version.json<br/>ใช้เตือนเมื่อมีเวอร์ชันใหม่"]
  end

  subgraph Supa["Supabase (us-east-1)"]
    AUTH["Auth<br/>อีเมล + รหัสผ่าน<br/>บังคับเข้าใหม่ทุก 12 ชม."]
    API["PostgREST API<br/>+ RPC functions"]
    DB[("Postgres<br/>ตาราง + view + RLS")]
    ST[("Storage<br/>product-images · backups")]
    FN["Edge Function daily-backup<br/>+ pg_cron 18:00"]
  end

  GH -- "push main → deploy อัตโนมัติ" --> WEB
  U1 & U2 & U3 --> WEB
  SC -.-> U2
  WEB -- "supabase-js (publishable key)" --> AUTH
  WEB --> API --> DB
  WEB -- "อัปโหลด / signed URL รูป" --> ST
  WEB -. "ตรวจทุกระยะ" .-> VER
  FN -- "สำรองทุกวัน" --> DB
  FN --> ST
```

### ไฟล์ที่ทำงานนอกเว็บ (โฟลเดอร์ TTV-Stock)

```mermaid
flowchart LR
  MS["manual-stock/<เดือน><br/>สต็อกนับมือ"] --> PY["import-tools/<br/>build_import_files.py"]
  PY --> IR["import-ready/<วันที่><br/>ไฟล์ Excel 5 หมวด"]
  IR -- "นำเข้าผ่านหน้า จัดการสินค้า" --> APP["เว็บแอป"]
  IR --> VF["verify_import.mjs<br/>ตรวจยอดหลังนำเข้า"]
  DW["daily-withdraw/<br/>PDF Shopee / Lazada / TikTok"] -- "เบิกออกจาก PDF" --> APP
  APP -- "สำรองข้อมูล Excel" --> BK["backup/"]
```

---

## 2. โครงสร้างโค้ดฝั่งหน้าเว็บ

```mermaid
flowchart TB
  MAIN["main.jsx"] --> APP["App.jsx<br/>จัดการ session · ธีม · 12 ชม."]
  APP -->|ยังไม่เข้าสู่ระบบ| LOGIN["LoginForm"]
  APP -->|เข้าสู่ระบบแล้ว| SIGNED["SignedIn<br/>โหลด profile + role"]
  SIGNED --> SHELL["AppShell<br/>TitleBar · Sidebar · StatusBar · UpdateBanner"]

  SHELL --> P1["ProductsPage<br/>สินค้าคงคลัง (โหลดทันที)"]
  SHELL --> P2["ShelfMapPage<br/>ผังชั้นวาง 2D / 3D (three.js)"]
  SHELL --> P3["MovementPage<br/>รับเข้า / เบิกออก"]
  SHELL --> P4["AdjustPage<br/>ปรับยอด"]
  SHELL --> P5["HistoryPage<br/>ประวัติ + สรุปเบิกเช้า-บ่าย"]
  SHELL --> P6["MonthlySalesPage<br/>ยอดขายรายเดือน"]
  SHELL --> P7["ManagePage<br/>จัดการสินค้า / นำเข้า / ชุดสินค้า"]

  subgraph LIB["src/lib (ตรรกะล้วน มีเทสต์ทุกไฟล์)"]
    REPO["repositories.js<br/>ชั้นเดียวที่คุยกับ Supabase"]
    RULES["stockRules · adjust · bundles<br/>bulkIssue · bulkReceive"]
    PDF["pdfIssue · picklist · pdfText<br/>(pdfjs-dist)"]
    XL["spreadsheet · stockSheetImport<br/>expressImport (Excel)"]
    SH["shelf · shelf3d · shelfAnalytics<br/>shelfPrint · shelfPlanFile"]
    ROLE["roles · menu · sessionLimit"]
  end

  P1 & P2 & P3 & P4 & P5 & P6 & P7 --> LIB
  REPO --> SB["supabaseClient.js"]
```

หน้าอื่นนอกจากสินค้าคงคลังโหลดแบบ lazy (`lazyPage`) ตอนเปิดครั้งแรก

---

## 3. เมนูและสิทธิ์ตามบทบาท

| เมนู | Developer (`admin`) | Store/QC (`store_qc`) | พนักงาน (`staff`) | Manager / Marketing / บัญชี |
|---|:-:|:-:|:-:|:-:|
| สินค้าคงคลัง | ✅ | ✅ | ✅ | 👁 ดู |
| ผังชั้นวาง (ดู) | ✅ | ✅ | ✅ | 👁 ดู |
| ผังชั้นวาง: วาง/ย้ายสินค้าในช่อง | ✅ | ✅ | ✅ | ❌ |
| ผังชั้นวาง: แก้โครงผัง (โซน/ขนาด/ทางเดิน) | ✅ | ✅ | ❌ | ❌ |
| รับเข้า / เบิกออก / ส่งซ่อม / ซ่อมเสร็จ | ✅ | ✅ | ✅ | ❌ |
| เบิกออกจาก PDF ร้านออนไลน์ | ✅ | ✅ | ❌ | ❌ |
| ปรับยอด / ตัดจำหน่าย | ✅ | ✅ | ❌ | ❌ |
| ประวัติการเคลื่อนไหว | ✅ | ✅ | ✅ | 👁 ดู |
| ยอดขายรายเดือน | ✅ | ✅ | ✅ | 👁 ดู |
| จัดการสินค้า (เพิ่ม/แก้/ปิดใช้งาน/นำเข้า/ชุดสินค้า) | ✅ | ✅ | ❌ | ❌ |

ที่มา: `src/lib/roles.js`, `src/lib/menu.js` — ฐานข้อมูลตรวจซ้ำด้วย `current_app_role()` ใน RLS และ RPC

---

## 4. โครงสร้างฐานข้อมูล (ER Diagram)

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "1 บัญชี = 1 profile"
  PROFILES ||--o{ STOCK_MOVEMENTS : "created_by"
  PROFILES ||--o{ ONLINE_ISSUED_ORDERS : "created_by"
  PRODUCTS ||--o{ STOCK_MOVEMENTS : "มีรายการเคลื่อนไหว"
  PRODUCTS ||--o{ PRODUCT_MONTHLY_SALES : "ยอดขายรายเดือน"
  PRODUCTS ||--o{ PRODUCT_BUNDLE_ITEMS : "เป็นส่วนของชุด"
  PRODUCT_BUNDLES ||--|{ PRODUCT_BUNDLE_ITEMS : "ประกอบด้วย"
  PRODUCTS ||--o{ PRODUCT_PLACEMENTS : "วางอยู่ในช่อง"
  RACK_ZONES ||--o{ RACK_CELLS : "มีช่อง"
  RACK_CELLS ||--o{ PRODUCT_PLACEMENTS : "zone_code, col, level"

  PROFILES {
    uuid id PK
    text display_name
    text role "admin | store_qc | staff | manager | marketing | accounting"
  }
  PRODUCTS {
    uuid id PK
    text sku UK
    text barcode UK
    text name
    text category
    text unit
    numeric reorder_point
    bool active
    text image_path "Storage"
    text location
    numeric avg_monthly_sales
    text legacy_sku
  }
  STOCK_MOVEMENTS {
    uuid id PK
    uuid product_id FK
    text type "in | out | adjust | to_repair | repaired | write_off"
    numeric quantity
    date movement_date
    text note
    uuid created_by FK
    timestamptz created_at
  }
  ONLINE_ISSUED_ORDERS {
    text platform PK "shopee | lazada | tiktok"
    text order_no PK
    text sku PK
    date movement_date
  }
  PRODUCT_MONTHLY_SALES {
    uuid product_id PK
    int year PK
    int month PK
  }
  PRODUCT_BUNDLES {
    text sku PK "รหัสชุดสินค้า"
  }
  PRODUCT_BUNDLE_ITEMS {
    uuid product_id FK
    numeric quantity
  }
  RACK_ZONES {
    text code PK "A-Z / AA"
    int cols
    int levels
    numeric floor_x
    numeric floor_y
    numeric rotation_deg
  }
  RACK_CELLS {
    text zone_code PK
    int col PK
    int level PK
    text label
    text color
    bool removed
  }
  PRODUCT_PLACEMENTS {
    uuid product_id FK
    text zone_code FK
    int col
    int level
  }
  FLOOR_FEATURES {
    int id PK "ประตู / เสา / โต๊ะ บนผังพื้น"
  }
```

**View**
- `product_stock` — สินค้า + **จำนวนคงเหลือ** (รวมจาก `stock_movements`) + สถานะ หมด / ใกล้หมด / ปกติ — หน้าสินค้าคงคลังอ่านจาก view นี้
- ตาราง `backup_log` — ผลการสำรองข้อมูลอัตโนมัติแต่ละรอบ (ดู [backup-restore.md](backup-restore.md))
- `warehouse_stock`, ตาราง `warehouses`, `product_warehouses` — ของระบบคลังย่อยเดิม (ตามแผนอัพเดทถัดไปจะเอาออก)

**ฟังก์ชัน RPC (เขียนข้อมูลสำคัญผ่านฟังก์ชันเท่านั้น)**

| ฟังก์ชัน | ใช้ทำอะไร |
|---|---|
| `record_movement` | บันทึกรายการเคลื่อนไหว 1 รายการ (ตรวจสิทธิ์ + ห้ามสต็อกติดลบ) |
| `record_movements` | รับเข้า / เบิกออกหลายรายการพร้อมกัน (ทั้งหมดหรือไม่เลย) |
| `record_online_issue` | เบิกออกจาก PDF + จดเลขคำสั่งซื้อกันเบิกซ้ำ |
| `save_product_bundle` / `delete_product_bundle` | จัดการชุดสินค้า (1 SKU ชุด → หลายสินค้า) |
| `delete_products` | ลบสินค้าที่ปิดใช้งานแล้ว พร้อมประวัติ (ห้ามลบถ้าเป็นชิ้นส่วนของชุดสินค้า) |
| `resize_rack_zone` / `delete_rack_zone` | ปรับขนาด / ลบโซนชั้นวาง |
| `shelf_movement_stats` | สถิติการเคลื่อนไหวต่อช่อง (heatmap / analytics) |
| `current_app_role` | คืนบทบาทของผู้ใช้ปัจจุบัน ใช้ใน RLS |
| `backup_token_valid` | ตรวจ token ของตัวตั้งเวลาสำรองข้อมูล (เรียกได้เฉพาะ service role) |

---

## 5. การไหลของข้อมูลหลัก

### 5.1 รับเข้า / เบิกออก / ปรับยอด

```mermaid
sequenceDiagram
  actor U as ผู้ใช้
  participant UI as MovementPage / AdjustPage
  participant L as lib (stockRules, adjust)
  participant R as repositories.js
  participant DB as Supabase RPC + Postgres

  U->>UI: เลือกสินค้า (ค้นหา / สแกนบาร์โค้ด) + จำนวน
  UI->>L: ตรวจกฎ (> 0, ไม่เกินคงเหลือ, ปรับยอดต้องมีหมายเหตุ)
  L-->>UI: ผ่าน / ข้อความผิดพลาดภาษาไทย
  UI->>R: recordMovement(s)
  R->>DB: rpc record_movement(s)
  DB->>DB: ตรวจ role + ล็อกแถว + คำนวณคงเหลือ
  DB-->>R: สำเร็จ / error
  R-->>UI: toThaiError(error)
  UI->>R: โหลด product_stock ใหม่
```

### 5.2 เบิกออกจาก PDF ร้านออนไลน์ (Shopee / Lazada / TikTok)

```mermaid
flowchart LR
  A["อัปโหลด PDF picklist"] --> B["pdfText.js<br/>ดึงข้อความด้วย pdfjs"]
  B --> C["picklist.js<br/>แยกแพลตฟอร์ม → แถว order / SKU / จำนวน"]
  C --> D["bundles.js<br/>แตก SKU ชุดเป็นสินค้าย่อย"]
  D --> E["pdfIssue.js<br/>รวมยอด · เทียบสต็อก · หาเลขคำสั่งซื้อซ้ำ"]
  E --> F{"ตรวจกับ<br/>online_issued_orders"}
  F -- "เคยเบิกแล้ว" --> G["ตัดออก / แจ้งเตือน"]
  F -- "ใหม่" --> H["rpc record_online_issue<br/>เบิกออก + จดเลขคำสั่งซื้อ"]
```

### 5.3 นำเข้า / ส่งออก Excel

```mermaid
flowchart LR
  X1["ไฟล์สต็อก Excel"] -->|stockSheetImport| P["ManagePage / ProductImport"]
  X2["ไฟล์ Express"] -->|expressImport| P
  X3["ไฟล์รูปสินค้า (zip/Excel)"] -->|zipReader · ImageSheetUpdate| P
  P --> DB[("products · stock_movements<br/>product_monthly_sales · Storage")]
  DB -->|spreadsheet.js · write-excel-file| O["ส่งออก Excel / สำรองข้อมูล (BackupButton)"]
```

### 5.4 ผังชั้นวาง

```mermaid
flowchart LR
  Z["rack_zones<br/>โซน + ตำแหน่งบนพื้น"] --> G["ShelfGrid (2D)"]
  C["rack_cells<br/>ชื่อ/สีช่อง"] --> G
  PL["product_placements"] --> G
  F["floor_features"] --> V3["Warehouse3DView (three.js)"]
  Z --> V3
  PL --> V3
  ST["rpc shelf_movement_stats"] --> AN["ShelfAnalytics<br/>ช่องที่เคลื่อนไหวบ่อย"]
  G --> PR["ShelfPrintBar<br/>พิมพ์ป้าย / ผัง"]
```

---

## 6. สรุปเทคโนโลยี

| ส่วน | ใช้อะไร |
|---|---|
| หน้าเว็บ | React 19, Vite 8, CSS ล้วน (ฟอนต์ IBM Plex Sans Thai) |
| 3D | three.js |
| อ่าน PDF | pdfjs-dist |
| Excel | read-excel-file, write-excel-file |
| ฐานข้อมูล / Auth / ไฟล์รูป | Supabase (Postgres + RLS, Auth, Storage) |
| โฮสต์ | Vercel (deploy อัตโนมัติจาก `main`) |
| สำรองข้อมูล | pg_cron + pg_net → Supabase Edge Function → Storage bucket `backups` |
| เทสต์ / lint | Vitest, oxlint |
