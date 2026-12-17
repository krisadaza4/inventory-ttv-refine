// ราคาทุนสินค้า (v1.39.0): ทุนต่อหน่วยจาก Express (เข้าก่อนออกก่อน) หรือฝ่ายบัญชีกรอกเอง
// มูลค่า = คงเหลือในระบบนี้ (ยอดของ Store/QC) × ทุนต่อหน่วย (ฝ่ายบัญชีกำหนด 2026-12-17)

export const COST_SOURCE = { EXPRESS: 'express', MANUAL: 'manual' }

export const COST_SOURCE_LABEL = {
  [COST_SOURCE.EXPRESS]: 'Express',
  [COST_SOURCE.MANUAL]: 'กรอกเอง',
}

// ตัวกรองในหน้าต้นทุน
export const COST_FILTER = { ALL: '', WITH: 'with', MISSING: 'missing', MISSING_STOCK: 'missing-stock' }

export const COST_COLUMNS = 'product_id, unit_cost, source, express_code, note, updated_at'
export const COST_HISTORY_COLUMNS = 'id, product_id, old_cost, new_cost, source, changed_at'

export const MAX_UNIT_COST = 9999999999
export const COST_DECIMALS = 4
export const NOTE_MAX = 200

const round2 = (n) => Math.round(n * 100) / 100
const toNumberOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v))

export function toProductCost(row) {
  return {
    productId: row.product_id,
    unitCost: Number(row.unit_cost),
    source: row.source,
    expressCode: row.express_code ?? '',
    note: row.note ?? '',
    updatedAt: row.updated_at,
  }
}

export function toCostHistory(row) {
  return {
    id: row.id,
    productId: row.product_id,
    oldCost: toNumberOrNull(row.old_cost),
    newCost: toNumberOrNull(row.new_cost),
    source: row.source ?? '',
    changedAt: row.changed_at,
  }
}

// ทุนที่กรอกเอง: ส่งเฉพาะคอลัมน์ที่ grant ไว้ (updated_at / updated_by ฐานข้อมูลใส่เอง)
export function toManualCostRow({ productId, unitCost, note }) {
  const text = String(note ?? '').trim()
  return {
    product_id: productId,
    unit_cost: unitCost,
    source: COST_SOURCE.MANUAL,
    express_code: null,
    note: text === '' ? null : text,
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

// แถวของตารางต้นทุน: ทุกสินค้า (มีทุนหรือยังไม่มี) คงเหลือติดลบคิดมูลค่าเป็น 0
export function buildCostRows(products, costs) {
  const byProduct = new Map(costs.map((c) => [c.productId, c]))
  return products.map((product) => {
    const cost = byProduct.get(product.id) ?? null
    const unitCost = cost ? cost.unitCost : null
    const onHand = Math.max(0, Number(product.onHand) || 0)
    const repairQty = Math.max(0, Number(product.repairQty) || 0)
    return {
      product,
      cost,
      unitCost,
      value: unitCost === null ? null : round2(unitCost * onHand),
      repairValue: unitCost === null ? null : round2(unitCost * repairQty),
    }
  })
}

const hasStock = (row) => Number(row.product.onHand) > 0 || Number(row.product.repairQty) > 0

export function summarizeCosts(rows) {
  const summary = { count: rows.length, withCost: 0, missing: 0, missingWithStock: 0, stockValue: 0, repairValue: 0 }
  for (const row of rows) {
    if (row.unitCost === null) {
      summary.missing += 1
      if (hasStock(row)) summary.missingWithStock += 1
    } else {
      summary.withCost += 1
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
    if (row.unitCost !== null) {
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
  if (filter === COST_FILTER.WITH) return rows.filter((r) => r.unitCost !== null)
  if (filter === COST_FILTER.MISSING) return rows.filter((r) => r.unitCost === null)
  if (filter === COST_FILTER.MISSING_STOCK) return rows.filter((r) => r.unitCost === null && hasStock(r))
  return rows
}

const SORT_VALUE = {
  sku: (r) => r.product.sku,
  unitCost: (r) => r.unitCost,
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
