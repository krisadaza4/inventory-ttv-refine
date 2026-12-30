// ต้นทุนสินค้าต่อล็อต (v1.45.0): 1 สินค้ามีหลายล็อต แต่ละล็อตมีวันที่ เลขล็อต จำนวนรับเข้า และราคาของตัวเอง
// จำนวนที่เหลือของแต่ละล็อตคิดจากคงเหลือในระบบ (ยอดของ Store/QC) แบบเข้าก่อนออกก่อน (ผู้ใช้กำหนด 2026-12-29)

export const LOT_SOURCE = { IMPORT: 'import', MANUAL: 'manual' }

export const LOT_SOURCE_LABEL = {
  [LOT_SOURCE.IMPORT]: 'ไฟล์บัญชี',
  [LOT_SOURCE.MANUAL]: 'กรอกเอง',
}

// ตัวกรองในหน้าต้นทุน (ESTIMATED = ของในระบบมากกว่าจำนวนที่รับเข้าทุกล็อต)
export const COST_FILTER = { ALL: '', WITH: 'with', MULTI: 'multi', ESTIMATED: 'estimated', MISSING: 'missing', MISSING_STOCK: 'missing-stock' }

export const LOT_COLUMNS = 'id, product_id, lot_date, lot_no, qty, unit_cost, source, import_key, note, created_at, updated_at'
export const LOT_HISTORY_COLUMNS = 'id, product_id, action, old_lot, new_lot, changed_at'

export const MAX_UNIT_COST = 9999999999
export const MAX_LOT_QTY = 9999999999
export const COST_DECIMALS = 4
export const QTY_DECIMALS = 2
export const NOTE_MAX = 200
export const LOT_NO_MAX = 60

const round2 = (n) => Math.round(n * 100) / 100
const round4 = (n) => Math.round(n * 10000) / 10000
const toNumberOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v))
const textOrNull = (v) => {
  const text = String(v ?? '').trim()
  return text === '' ? null : text
}

export function toCostLot(row) {
  return {
    id: row.id,
    productId: row.product_id,
    lotDate: row.lot_date,
    lotNo: row.lot_no ?? '',
    qty: toNumberOrNull(row.qty),
    unitCost: Number(row.unit_cost),
    source: row.source,
    importKey: row.import_key ?? '',
    note: row.note ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const toHistoryLot = (lot) =>
  lot && { lotDate: lot.lot_date, lotNo: lot.lot_no ?? '', qty: toNumberOrNull(lot.qty), unitCost: Number(lot.unit_cost) }

export function toLotHistory(row) {
  return {
    id: row.id,
    productId: row.product_id,
    action: row.action,
    oldLot: toHistoryLot(row.old_lot ?? null),
    newLot: toHistoryLot(row.new_lot ?? null),
    changedAt: row.changed_at,
  }
}

// คอลัมน์ที่แก้ได้ (updated_at / updated_by ฐานข้อมูลใส่เอง) แก้ล็อตจากไฟล์ = นับเป็นกรอกเอง
export function toLotUpdateRow({ lotDate, lotNo, qty, unitCost, note }) {
  return {
    lot_date: lotDate,
    lot_no: textOrNull(lotNo),
    qty: qty ?? null,
    unit_cost: unitCost,
    source: LOT_SOURCE.MANUAL,
    note: textOrNull(note),
  }
}

export function toLotInsertRow(lot) {
  return {
    ...toLotUpdateRow(lot),
    product_id: lot.productId,
    source: lot.importKey ? LOT_SOURCE.IMPORT : LOT_SOURCE.MANUAL,
    import_key: textOrNull(lot.importKey),
  }
}

// ข้อความในช่องกรอกทุน → { value } หรือ { error } รับ "1,234.50" ได้ ทศนิยมไม่เกิน 4 ตำแหน่ง
export function parseUnitCost(input) {
  const text = String(input ?? '').trim().replace(/,/g, '')
  if (text === '') return { error: 'กรุณากรอกราคาทุน' }
  if (!/^\d+(\.\d+)?$/.test(text)) return { error: 'ราคาทุนต้องเป็นตัวเลข 0 ขึ้นไป' }
  const [, decimals = ''] = text.split('.')
  if (decimals.length > COST_DECIMALS) return { error: `ทศนิยมได้ไม่เกิน ${COST_DECIMALS} ตำแหน่ง` }
  const value = Number(text)
  if (value > MAX_UNIT_COST) return { error: 'ราคาทุนมากเกินไป' }
  return { value }
}

// จำนวนรับเข้าของล็อต → { value } หรือ { error } ว่างได้ (value: null = ไม่ทราบจำนวน)
export function parseLotQty(input) {
  const text = String(input ?? '').trim().replace(/,/g, '')
  if (text === '') return { value: null }
  if (!/^\d+(\.\d+)?$/.test(text) || Number(text) === 0) return { error: 'จำนวนต้องเป็นตัวเลขมากกว่า 0' }
  const [, decimals = ''] = text.split('.')
  if (decimals.length > QTY_DECIMALS) return { error: `ทศนิยมได้ไม่เกิน ${QTY_DECIMALS} ตำแหน่ง` }
  const value = Number(text)
  if (value > MAX_LOT_QTY) return { error: 'จำนวนมากเกินไป' }
  return { value }
}

// ใหม่ → เก่า วันเดียวกันดูเลขล็อต แล้ว id (ลำดับคงที่ทุกครั้งที่เปิด)
export const sortLots = (lots) =>
  [...lots].sort(
    (a, b) =>
      b.lotDate.localeCompare(a.lotDate) ||
      String(b.lotNo).localeCompare(String(a.lotNo), 'en', { numeric: true }) ||
      String(b.id).localeCompare(String(a.id)),
  )

// ราคาเฉลี่ยถ่วงน้ำหนักด้วยจำนวนรับเข้า ใช้เฉพาะส่วนที่เกินจำนวนรับเข้าของทุกล็อต
function averageLotCost(lots) {
  const known = lots.filter((l) => l.qty !== null)
  const qty = known.reduce((sum, l) => sum + l.qty, 0)
  if (qty === 0) return null
  return round4(known.reduce((sum, l) => sum + l.qty * l.unitCost, 0) / qty)
}

// เข้าก่อนออกก่อน: ของเก่าออกไปแล้ว ของที่เหลือจึงมาจากล็อตใหม่สุดไล่ย้อนลงไป
// extraQty = ของในระบบที่มากกว่าจำนวนรับเข้าทุกล็อต ยึดจำนวนตามระบบ คิดราคาเฉลี่ยของล็อตไปก่อน
export function allocateLots(onHand, lots) {
  let left = Math.max(0, Number(onHand) || 0)
  const sorted = sortLots(lots)
  const remainingOf = new Map()
  // ล็อตไม่ระบุจำนวนคิดทีหลังเสมอ: รับเฉพาะส่วนที่ล็อตอื่นไม่ครอบคลุม ไม่ว่าวันที่จะใหม่แค่ไหน
  for (const lot of [...sorted.filter((l) => l.qty !== null), ...sorted.filter((l) => l.qty === null)]) {
    const remaining = lot.qty === null ? left : Math.min(left, lot.qty)
    left = round2(left - remaining)
    remainingOf.set(lot, remaining)
  }
  const allocated = sorted.map((lot) => {
    const remaining = remainingOf.get(lot)
    // เบิกออก = รับเข้า − เหลือ (ล็อตไม่ระบุจำนวนรับเข้าจึงไม่ทราบ)
    const issued = lot.qty === null ? null : round2(lot.qty - remaining)
    return { ...lot, issued, remaining, value: round2(remaining * lot.unitCost) }
  })
  const extraCost = left > 0 ? averageLotCost(lots) : null
  const extraValue = extraCost === null ? 0 : round2(left * extraCost)
  return {
    lots: allocated,
    extraQty: extraCost === null ? 0 : left,
    extraCost,
    extraValue,
    value: round2(allocated.reduce((sum, l) => sum + l.value, extraValue)),
  }
}

// แถวของตารางต้นทุน: ทุกสินค้า (มีล็อตหรือยังไม่มี) คงเหลือติดลบคิดมูลค่าเป็น 0
// minCost/maxCost = ช่วงราคาของล็อตที่ยังมีของ (ของหมด = ราคาล็อตล่าสุด)
// รอซ่อมไม่รู้ว่ามาจากล็อตไหน ใช้ราคาเฉลี่ยของของที่เหลือ (ของหมด = ล็อตล่าสุด)
export function buildCostRows(products, lots) {
  const byProduct = new Map()
  for (const lot of lots) {
    const list = byProduct.get(lot.productId)
    if (list) list.push(lot)
    else byProduct.set(lot.productId, [lot])
  }
  return products.map((product) => {
    const own = byProduct.get(product.id) ?? []
    if (own.length === 0) {
      return { product, lots: [], hasCost: false, minCost: null, maxCost: null, liveLots: 0, extraQty: 0, extraCost: null, extraValue: 0, value: null, repairValue: null }
    }
    const result = allocateLots(product.onHand, own)
    const live = result.lots.filter((l) => l.remaining > 0)
    const prices = (live.length > 0 ? live : result.lots.slice(0, 1)).map((l) => l.unitCost)
    const onHand = Math.max(0, Number(product.onHand) || 0)
    const repairQty = Math.max(0, Number(product.repairQty) || 0)
    const repairCost = onHand > 0 ? result.value / onHand : prices[0]
    return {
      product,
      ...result,
      hasCost: true,
      minCost: Math.min(...prices),
      maxCost: Math.max(...prices),
      liveLots: live.length,
      repairValue: round2(repairCost * repairQty),
    }
  })
}

const hasStock = (row) => Number(row.product.onHand) > 0 || Number(row.product.repairQty) > 0

export function summarizeCosts(rows) {
  const summary = { count: rows.length, withCost: 0, missing: 0, missingWithStock: 0, estimated: 0, stockValue: 0, repairValue: 0 }
  for (const row of rows) {
    if (!row.hasCost) {
      summary.missing += 1
      if (hasStock(row)) summary.missingWithStock += 1
    } else {
      summary.withCost += 1
      if (row.extraQty > 0) summary.estimated += 1
      summary.stockValue += row.value
      summary.repairValue += row.repairValue
    }
  }
  summary.stockValue = round2(summary.stockValue)
  summary.repairValue = round2(summary.repairValue)
  return summary
}

// มูลค่าแยกตามหมวดหมู่ เรียงมูลค่ามาก → น้อย
export function costsByCategory(rows) {
  const groups = new Map()
  for (const row of rows) {
    const key = String(row.product.category ?? '').trim() || 'ไม่ระบุหมวด'
    const g = groups.get(key) ?? { category: key, count: 0, withCost: 0, stockValue: 0, repairValue: 0 }
    g.count += 1
    if (row.hasCost) {
      g.withCost += 1
      g.stockValue += row.value
      g.repairValue += row.repairValue
    }
    groups.set(key, g)
  }
  return [...groups.values()]
    .map((g) => ({ ...g, stockValue: round2(g.stockValue), repairValue: round2(g.repairValue) }))
    .sort((a, b) => b.stockValue - a.stockValue || a.category.localeCompare(b.category, 'th'))
}

export function filterCostRows(rows, filter) {
  if (filter === COST_FILTER.WITH) return rows.filter((r) => r.hasCost)
  if (filter === COST_FILTER.MULTI) return rows.filter((r) => r.liveLots > 1)
  if (filter === COST_FILTER.ESTIMATED) return rows.filter((r) => r.extraQty > 0)
  if (filter === COST_FILTER.MISSING) return rows.filter((r) => !r.hasCost)
  if (filter === COST_FILTER.MISSING_STOCK) return rows.filter((r) => !r.hasCost && hasStock(r))
  return rows
}

const SORT_VALUE = {
  sku: (r) => r.product.sku,
  unitCost: (r) => r.maxCost,
  onHand: (r) => Number(r.product.onHand),
  value: (r) => r.value,
  repairValue: (r) => r.repairValue,
}

// ค่าว่าง (ยังไม่มีทุน) อยู่ท้ายเสมอทั้งสองทิศ
export function sortCostRows(rows, key, dir) {
  const get = SORT_VALUE[key] ?? SORT_VALUE.sku
  const sign = dir === 'desc' ? -1 : 1
  return [...rows].sort((a, b) => {
    const va = get(a)
    const vb = get(b)
    if (va === null && vb === null) return a.product.sku.localeCompare(b.product.sku, 'th')
    if (va === null) return 1
    if (vb === null) return -1
    const diff = typeof va === 'string' ? va.localeCompare(vb, 'th', { numeric: true }) : va - vb
    return diff === 0 ? a.product.sku.localeCompare(b.product.sku, 'th') : sign * diff
  })
}

const MONEY = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const UNIT_COST = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: COST_DECIMALS })

// เงินบาท 2 ตำแหน่ง เช่น 1,368,732.02
export const formatMoney = (value) => MONEY.format(Number(value))
// ทุนต่อหน่วย 2–4 ตำแหน่ง เช่น 260.59 / 22.7051
export const formatUnitCost = (value) => UNIT_COST.format(Number(value))
