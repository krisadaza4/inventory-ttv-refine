// คอลัมน์ที่อ่าน (แถวฐานข้อมูลเป็น snake_case, ในแอปเป็น camelCase)
export const PRODUCT_COLUMNS = 'id, sku, barcode, name, category, unit, reorder_point, active, on_hand, image_path, location, avg_monthly_sales, repair_qty, legacy_sku, subcategory'
export const MOVEMENT_COLUMNS =
  'id, product_id, type, quantity, movement_date, note, created_by, created_at, ' +
  'product:products(name, sku, unit, category), recorder:profiles(display_name)'
export const PROFILE_COLUMNS = 'id, display_name, role'
export const MONTHLY_SALES_COLUMNS = 'product_id, year, month, quantity'

const trimText = (value) => String(value ?? '').trim()

// numeric จาก Supabase อาจมาเป็นข้อความ
const toNumber = (value) => (trimText(value) === '' ? 0 : Number(value))

// แถวจาก view product_stock
export function toProduct(row) {
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode,
    name: row.name,
    category: row.category,
    // หมวดย่อย ('' = ไม่ระบุ) ใช้กับสินค้าออนไลน์และอะไหล่
    subcategory: row.subcategory ?? '',
    unit: row.unit,
    reorderPoint: toNumber(row.reorder_point),
    active: row.active,
    // on_hand = ของดี (เบิกได้), repair_qty = รอซ่อม
    onHand: toNumber(row.on_hand),
    repairQty: toNumber(row.repair_qty),
    // รหัสเดิมก่อนแก้ชื่อ (ใช้จับคู่ตอนนำเข้าไฟล์สต็อก) ไม่มี = ''
    legacySku: row.legacy_sku ?? '',
    // ที่อยู่ไฟล์ใน bucket product-images (null = ไม่มีรูป) ใช้ signImageUrls แปลงเป็นลิงก์
    imagePath: row.image_path ?? null,
    location: row.location ?? '',
    // ยอดขายเฉลี่ย/เดือนจากไฟล์สต็อก (null = ไม่มีข้อมูล)
    avgMonthlySales: trimText(row.avg_monthly_sales) === '' ? null : Number(row.avg_monthly_sales),
  }
}

// ส่งเฉพาะคอลัมน์ที่ grant insert/update ไว้ (ไม่มี id, created_at, updated_at)
// active เปลี่ยนผ่าน setProductActive เท่านั้น
export function toProductRow(product) {
  const barcode = trimText(product.barcode)
  const location = trimText(product.location)
  return {
    sku: trimText(product.sku),
    barcode: barcode || null,
    name: trimText(product.name),
    category: trimText(product.category),
    // ไม่ส่งมา = ไม่แก้ค่าเดิม (เช่น นำเข้าจากไฟล์)
    ...(product.subcategory === undefined ? {} : { subcategory: trimText(product.subcategory) }),
    unit: trimText(product.unit),
    reorder_point: toNumber(product.reorderPoint),
    location: location || null,
    // ฟอร์มสินค้าไม่มีช่องนี้: ไม่ส่งมา = ไม่แก้ค่าเดิม
    ...(product.avgMonthlySales === undefined
      ? {}
      : { avg_monthly_sales: product.avgMonthlySales === null ? null : toNumber(product.avgMonthlySales) }),
  }
}

// แถวจาก record_movement ไม่มี product/recorder ที่ join มา
// หมายเหตุอัตโนมัติจากการนำเข้ายอดเริ่มต้น ("ยอดเริ่มต้นจากไฟล์ … (ของดี …, รอซ่อม …)")
// ผู้ใช้สั่งไม่ให้แสดง (2026-11-05) แต่ฐานข้อมูลยังเก็บไว้ เพราะรายการปรับยอดต้องมีหมายเหตุ
// ซ่อนตรงนี้ที่เดียว หน้าประวัติ ไฟล์ Excel และไฟล์สำรองจึงเห็นเป็นช่องว่างเหมือนกัน
export const IMPORT_NOTE_PREFIX = 'ยอดเริ่มต้นจากไฟล์'

export function visibleNote(note) {
  return typeof note === 'string' && note.startsWith(IMPORT_NOTE_PREFIX) ? '' : note
}

export function toMovement(row) {
  return {
    id: row.id,
    productId: row.product_id,
    type: row.type,
    quantity: toNumber(row.quantity),
    movementDate: row.movement_date,
    note: visibleNote(row.note),
    createdBy: row.created_by,
    createdAt: row.created_at,
    productName: row.product?.name ?? '',
    productSku: row.product?.sku ?? '',
    unit: row.product?.unit ?? '',
    productCategory: row.product?.category ?? '',
    recordedByName: row.recorder?.display_name ?? '',
  }
}

export function toProfile(row) {
  if (!row) return null
  return { id: row.id, displayName: row.display_name, role: row.role }
}

// แถวจาก product_monthly_sales (year เป็น ค.ศ.)
export function toMonthlySale(row) {
  return {
    productId: row.product_id,
    year: Number(row.year),
    month: Number(row.month),
    quantity: toNumber(row.quantity),
  }
}

export function toMonthlySaleRow(sale) {
  return {
    product_id: sale.productId,
    year: sale.year,
    month: sale.month,
    quantity: toNumber(sale.quantity),
    updated_at: new Date().toISOString(),
  }
}

// --- ผังชั้นวาง (supabase/migration_shelf_map.sql) ---
export const RACK_ZONE_COLUMNS = 'code, name, cols, levels, gap_after, sort_order, floor_x, floor_y, rotation_deg, cols_reversed'
export const RACK_CELL_COLUMNS = 'zone_code, col, level, label, color, removed'
export const PLACEMENT_COLUMNS = 'id, product_id, zone_code, col, level, qty'

const optionalNumber = (value) => (value === null || value === undefined || trimText(value) === '' ? null : Number(value))

// floorX/floorY = ตำแหน่งบนพื้นโกดัง (เมตร) null = จัดเรียงอัตโนมัติในมุมมอง 3D
export function toRackZone(row) {
  return {
    code: row.code,
    name: row.name ?? '',
    cols: Number(row.cols),
    levels: Number(row.levels),
    gapAfter: (row.gap_after ?? []).map(Number),
    sortOrder: Number(row.sort_order ?? 0),
    floorX: optionalNumber(row.floor_x),
    floorY: optionalNumber(row.floor_y),
    rotationDeg: Number(row.rotation_deg ?? 0),
    colsReversed: row.cols_reversed === true,
  }
}

// ตำแหน่งบนพื้นและทิศการนับคอลัมน์บันทึกเฉพาะเมื่อส่งมา (การนำเข้าผัง/แก้ชื่อโซนไม่ทับค่าที่จัดไว้)
export function toRackZoneRow(zone) {
  return {
    code: zone.code,
    name: trimText(zone.name) || null,
    gap_after: zone.gapAfter ?? [],
    sort_order: zone.sortOrder ?? 0,
    ...(zone.floorX === undefined ? {} : { floor_x: zone.floorX, floor_y: zone.floorY ?? null, rotation_deg: zone.rotationDeg ?? 0 }),
    ...(zone.colsReversed === undefined ? {} : { cols_reversed: zone.colsReversed === true }),
    updated_at: new Date().toISOString(),
  }
}

// ของบนพื้นโกดังในมุมมอง 3D (supabase/migration_shelf_floor.sql): ทางเดิน/ทางเข้า/อาคารอื่น เป็นสี่เหลี่ยม (x, z) = มุมซ้ายบน
export const FLOOR_FEATURE_COLUMNS = 'id, kind, x, z, w, d, heading_deg, label, asset, sort_order'

export function toFloorFeature(row) {
  return {
    id: row.id,
    kind: row.kind,
    x: Number(row.x),
    z: Number(row.z),
    w: Number(row.w),
    d: Number(row.d),
    headingDeg: Number(row.heading_deg ?? 0),
    label: row.label ?? '',
    asset: row.asset ?? null,
  }
}

// สถิติการเบิกออก (RPC shelf_movement_stats)
export function toMovementStat(row) {
  return { productId: row.product_id, picks: Number(row.picks) || 0, qty: Number(row.qty) || 0, lastDate: row.last_date ?? null }
}

export function toRackCell(row) {
  return {
    zoneCode: row.zone_code,
    col: Number(row.col),
    level: Number(row.level),
    label: row.label ?? '',
    color: row.color ?? null,
    removed: Boolean(row.removed),
  }
}

export function toRackCellRow(cell) {
  return {
    zone_code: cell.zoneCode,
    col: cell.col,
    level: cell.level,
    label: trimText(cell.label) || null,
    color: cell.color ?? null,
    removed: Boolean(cell.removed),
  }
}

// qty ว่าง = ไม่ระบุจำนวน (null)
export function toPlacement(row) {
  return {
    id: row.id,
    productId: row.product_id,
    zoneCode: row.zone_code,
    col: Number(row.col),
    level: Number(row.level),
    qty: trimText(row.qty) === '' ? null : Number(row.qty),
  }
}

export function toPlacementRow(placement) {
  return {
    product_id: placement.productId,
    zone_code: placement.zoneCode,
    col: placement.col,
    level: placement.level,
    qty: trimText(placement.qty) === '' ? null : Number(placement.qty),
  }
}
