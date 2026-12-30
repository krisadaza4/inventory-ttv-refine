// ตรรกะล้วนของการสำรองข้อมูลอัตโนมัติ ใช้ทั้งใน Edge Function (Deno) และเทสต์ (Vitest)

export const BUCKET = 'backups'
// ราคาทุนแยก bucket: Store/QC ดาวน์โหลด "backups" ได้ แต่ห้ามเห็นทุน (ดู supabase/migration_cost_backup.sql)
export const COST_BUCKET = 'cost-backups'
export const BACKUP_FORMAT = 'inventory-ttv-backup'
export const BACKUP_VERSION = 1

// จำนวนไฟล์ที่เก็บไว้ในแต่ละชั้น
export const KEEP = { daily: 14, weekly: 8, monthly: 12 }

// ตารางที่สำรอง และคอลัมน์ที่ใช้เรียง (primary key) ให้แบ่งหน้าได้ครบไม่ซ้ำ
// เรียงตามลำดับที่ต้องกู้คืน (ตารางที่ถูกอ้างถึงก่อน)
export const TABLES = [
  { name: 'profiles', order: ['id'] },
  { name: 'products', order: ['id'] },
  { name: 'stock_movements', order: ['id'] },
  { name: 'product_monthly_sales', order: ['product_id', 'year', 'month'] },
  { name: 'product_bundles', order: ['sku'] },
  { name: 'product_bundle_items', order: ['bundle_sku', 'product_id'] },
  { name: 'online_issued_orders', order: ['platform', 'order_no', 'sku'] },
  { name: 'rack_zones', order: ['code'] },
  { name: 'rack_cells', order: ['zone_code', 'col', 'level'] },
  { name: 'product_placements', order: ['id'] },
  { name: 'floor_features', order: ['id'] },
  { name: 'warehouses', order: ['id'] },
  { name: 'product_warehouses', order: ['product_id', 'warehouse_id'] },
]

// ห้ามย้ายตารางเหล่านี้ไปรวมใน TABLES
export const COST_TABLES = [
  { name: 'product_costs', order: ['product_id'] },
  { name: 'product_cost_history', order: ['id'] },
  { name: 'product_cost_lots', order: ['id'] },
  { name: 'product_cost_lot_history', order: ['id'] },
]

// prefix = คำนำหน้า path ใน backup_log และใน Google Drive ให้แยกจากไฟล์หลัก
export const SETS = [
  { label: 'ข้อมูลหลัก', bucket: BUCKET, prefix: '', tables: TABLES },
  { label: 'ราคาทุน', bucket: COST_BUCKET, prefix: 'cost-', tables: COST_TABLES },
]

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000
const pad = (n) => String(n).padStart(2, '0')

// วันที่ตามเวลาไทย: { iso: 'YYYY-MM-DD', month: 'YYYY-MM', day: 1-31, weekday: 0 (อาทิตย์) - 6 }
export function bangkokDate(now) {
  const t = new Date(now.getTime() + BANGKOK_OFFSET_MS)
  const month = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`
  return { iso: `${month}-${pad(t.getUTCDate())}`, month, day: t.getUTCDate(), weekday: t.getUTCDay() }
}

// ไฟล์ที่ต้องเขียนรอบนี้ [{ tier, path }]
// รายวันเขียนทุกครั้ง รายสัปดาห์เขียนวันอาทิตย์ รายเดือนเขียนวันที่ 1
// ถ้าชั้นนั้นยังไม่มีไฟล์เลย (เพิ่งเริ่มใช้) เขียนทันทีโดยไม่ต้องรอวัน
export function backupTargets(now, existing = {}) {
  const d = bangkokDate(now)
  const hasNone = (tier) => (existing[tier] ?? []).length === 0
  const targets = [{ tier: 'daily', path: `daily/${d.iso}.json.gz` }]
  if (d.weekday === 0 || hasNone('weekly')) targets.push({ tier: 'weekly', path: `weekly/${d.iso}.json.gz` })
  if (d.day === 1 || hasNone('monthly')) targets.push({ tier: 'monthly', path: `monthly/${d.month}.json.gz` })
  return targets
}

// ชื่อไฟล์ในโฟลเดอร์หนึ่งชั้นที่ต้องลบ (เก่าเกิน keep ไฟล์) ชื่อไฟล์เป็นวันที่ เรียงตามตัวอักษร = เรียงตามเวลา
export function namesToPrune(names, keep) {
  return names
    .filter((name) => name.endsWith('.json.gz'))
    .sort()
    .reverse()
    .slice(keep)
}

// ตรวจไฟล์ที่อ่านกลับมา: รูปแบบถูก และจำนวนแถวทุกตารางตรงกับที่ดึงมา คืนข้อความผิดพลาด หรือ null ถ้าผ่าน
export function verifyBackup(parsed, expectedCounts) {
  if (!parsed || parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION) return 'รูปแบบไฟล์ไม่ถูกต้อง'
  for (const [table, count] of Object.entries(expectedCounts)) {
    const rows = parsed.tables?.[table]
    if (!Array.isArray(rows)) return `ไม่มีตาราง ${table} ในไฟล์`
    if (rows.length !== count) return `ตาราง ${table} มี ${rows.length} แถว แต่ควรมี ${count} แถว`
  }
  return null
}
