// วิเคราะห์ผังชั้นวาง: สีต่อช่องตามโหมด (มุมมอง 3D) สินค้าขายเร็ว และคำแนะนำจัดวาง — ฟังก์ชันล้วน
import { cellHue, cellKey, formatCellCode, placementsByCell, placementsByProduct, quantityGap } from './shelf.js'

export const COLOR_MODE = { PRODUCT: 'product', HEAT: 'heat', STOCK: 'stock', CHECK: 'check' }

export const PERIODS = [30, 90, 180]

const GRAY = '#9ca3af'
const COLOR = {
  noPicks: '#cbd5e1',
  out: '#475569',
  low: '#dc2626',
  ok: '#16a34a',
  empty: '#06b6d4',
  mismatch: '#f97316',
  noQty: '#cbd5e1',
  match: '#86efac',
}
const HEAT_STOPS = ['#fde68a', '#fb923c', '#dc2626']

export const COLOR_MODES = [
  { value: COLOR_MODE.PRODUCT, label: 'ตามสินค้า', legend: [] },
  {
    value: COLOR_MODE.HEAT,
    label: 'ความถี่การหยิบ',
    legend: [
      { color: COLOR.noPicks, label: 'ไม่มีการเบิก' },
      { color: HEAT_STOPS[0], label: 'น้อย' },
      { color: HEAT_STOPS[1], label: 'กลาง' },
      { color: HEAT_STOPS[2], label: 'บ่อย' },
    ],
  },
  {
    value: COLOR_MODE.STOCK,
    label: 'สต็อกต่ำ',
    legend: [
      { color: COLOR.ok, label: 'ปกติ' },
      { color: COLOR.low, label: 'ถึงจุดสั่งซื้อ' },
      { color: COLOR.out, label: 'หมด' },
    ],
  },
  {
    value: COLOR_MODE.CHECK,
    label: 'ช่องว่าง / ยอดไม่ตรง',
    legend: [
      { color: COLOR.empty, label: 'ช่องว่าง' },
      { color: COLOR.mismatch, label: 'ยอดในผังไม่ตรง' },
      { color: COLOR.noQty, label: 'ไม่ได้ใส่จำนวน' },
      { color: COLOR.match, label: 'ตรง' },
    ],
  },
]

// ชั้นหยิบง่าย (ระดับเอว-ไหล่): ชั้น 2-4 ถ้าแร็คมีชั้นน้อยกว่านั้นใช้เท่าที่มี
export function goldenLevels(levels) {
  if (levels <= 1) return { min: 1, max: 1 }
  return { min: 2, max: Math.min(4, levels) }
}

export const isGolden = (zone, level) => {
  const g = goldenLevels(zone.levels)
  return level >= g.min && level <= g.max
}

// แถวจาก RPC shelf_movement_stats → Map productId → { picks, qty, lastDate }
export function statsByProduct(rows) {
  const map = new Map()
  for (const r of rows ?? []) map.set(r.productId, { picks: Number(r.picks) || 0, qty: Number(r.qty) || 0, lastDate: r.lastDate ?? null })
  return map
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const rgbToHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

// ไล่สี 0..1 ผ่าน HEAT_STOPS
export function heatColor(t) {
  const v = Math.min(1, Math.max(0, t)) * (HEAT_STOPS.length - 1)
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(v))
  const f = v - i
  const a = hexToRgb(HEAT_STOPS[i])
  const b = hexToRgb(HEAT_STOPS[i + 1])
  return rgbToHex(a.map((x, k) => x + (b[k] - x) * f))
}

const productColor = (cell, first) => {
  if (cell?.color === 'gray') return GRAY
  if (cell?.color) return `hsl(${Number(cell.color)}, 60%, 58%)`
  return `hsl(${cellHue(first.sku)}, 60%, 58%)`
}

// สีทุกช่องของทุกโซน: Map key → { color, filled, value? }
// filled=false = ช่องว่าง (วาดเป็นแผ่นบาง) ช่องที่ลบออกจากผังไม่อยู่ในผลลัพธ์
export function cellColors(mode, { zones, cells, placements, productMap, stats = new Map() }) {
  const cellMap = new Map(cells.map((c) => [cellKey(c), c]))
  const byCell = placementsByCell(placements)
  const byProduct = placementsByProduct(placements)
  const picksOf = (list) => list.reduce((sum, p) => sum + (stats.get(p.productId)?.picks ?? 0), 0)

  let maxPicks = 0
  if (mode === COLOR_MODE.HEAT) for (const list of byCell.values()) maxPicks = Math.max(maxPicks, picksOf(list))

  const result = new Map()
  for (const zone of zones) {
    for (let col = 1; col <= zone.cols; col += 1) {
      for (let level = 1; level <= zone.levels; level += 1) {
        const key = formatCellCode(zone.code, col, level)
        const cell = cellMap.get(key)
        if (cell?.removed) continue
        const list = (byCell.get(key) ?? []).filter((p) => productMap.has(p.productId))
        const products = list.map((p) => productMap.get(p.productId))
        if (list.length === 0) {
          result.set(key, {
            color: mode === COLOR_MODE.CHECK ? COLOR.empty : cell?.color && mode === COLOR_MODE.PRODUCT ? productColor(cell, null) : GRAY,
            filled: false,
          })
          continue
        }
        if (mode === COLOR_MODE.HEAT) {
          const picks = picksOf(list)
          // รากที่สอง: สินค้าขายดีตัวเดียวไม่กลบตัวอื่นจนเป็นสีเดียวกันหมด
          result.set(key, { color: picks > 0 ? heatColor(Math.sqrt(picks / maxPicks)) : COLOR.noPicks, filled: true, value: picks })
        } else if (mode === COLOR_MODE.STOCK) {
          const out = products.some((p) => p.onHand <= 0)
          const low = products.some((p) => p.reorderPoint > 0 && p.onHand <= p.reorderPoint)
          result.set(key, { color: out ? COLOR.out : low ? COLOR.low : COLOR.ok, filled: true })
        } else if (mode === COLOR_MODE.CHECK) {
          const gaps = products.map((p) => quantityGap(p, byProduct.get(p.id) ?? []))
          const color = gaps.some((g) => g !== null && g !== 0) ? COLOR.mismatch : gaps.every((g) => g === null) ? COLOR.noQty : COLOR.match
          result.set(key, { color, filled: true })
        } else {
          result.set(key, { color: productColor(cell, products[0]), filled: true })
        }
      }
    }
  }
  return result
}

// อัตราการใช้ช่องทุกโซน
export function usageByZone(zones, cells, placements) {
  const removed = new Set(cells.filter((c) => c.removed).map(cellKey))
  const used = new Set(placements.map(cellKey))
  return zones.map((zone) => {
    let total = 0
    let filled = 0
    for (let col = 1; col <= zone.cols; col += 1) {
      for (let level = 1; level <= zone.levels; level += 1) {
        const key = formatCellCode(zone.code, col, level)
        if (removed.has(key)) continue
        total += 1
        if (used.has(key)) filled += 1
      }
    }
    return { zone, used: filled, total, ratio: total ? filled / total : 0 }
  })
}

// สินค้าที่เบิกบ่อยที่สุด (รวมตัวที่ยังไม่อยู่ในผัง จะได้รู้ว่าควรวางที่ไหน)
export function topMovers(products, placements, stats, limit = 10) {
  const byProduct = placementsByProduct(placements)
  return products
    .map((product) => ({ product, ...(stats.get(product.id) ?? { picks: 0, qty: 0, lastDate: null }), placements: byProduct.get(product.id) ?? [] }))
    .filter((r) => r.picks > 0)
    .sort((a, b) => b.picks - a.picks || b.qty - a.qty || a.product.sku.localeCompare(b.product.sku))
    .slice(0, limit)
}

// คำแนะนำจัดวาง
// - moveDown: สินค้าขายเร็ว (20% แรกของสินค้าที่อยู่ในผังและมีการเบิก อย่างน้อย 2 ครั้ง) ที่ทุกช่องอยู่นอกชั้นหยิบง่าย
//   แนะนำช่องว่างชั้นหยิบง่ายที่ใกล้ที่สุดในโซนเดียวกัน ถ้าไม่มี แนะนำสลับกับสินค้าที่ไม่มีการเบิกซึ่งกินชั้นหยิบง่ายอยู่
// - idleGolden: สินค้าที่ไม่มีการเบิกเลยในช่วงนี้แต่อยู่ชั้นหยิบง่าย
export function slottingAdvice({ zones, cells, placements, products, stats }) {
  const zoneMap = new Map(zones.map((z) => [z.code, z]))
  const productMap = new Map(products.map((p) => [p.id, p]))
  const valid = placements.filter((p) => productMap.has(p.productId) && zoneMap.has(p.zoneCode))
  const byProduct = placementsByProduct(valid)
  const picksOf = (id) => stats.get(id)?.picks ?? 0

  const ranked = [...byProduct.keys()].filter((id) => picksOf(id) > 0).sort((a, b) => picksOf(b) - picksOf(a))
  const fastCount = Math.max(1, Math.ceil(ranked.length * 0.2))
  const fast = ranked.slice(0, fastCount).filter((id) => picksOf(id) >= 2)

  const golden = (p) => isGolden(zoneMap.get(p.zoneCode), p.level)
  const idle = valid
    .filter((p) => picksOf(p.productId) === 0 && golden(p))
    .map((placement) => ({ product: productMap.get(placement.productId), placement }))
    .sort((a, b) => cellKey(a.placement).localeCompare(cellKey(b.placement)))

  const blocked = new Set(cells.filter((c) => c.removed).map(cellKey))
  const taken = new Set(valid.map(cellKey))
  const reserved = new Set()
  const swapped = new Set()

  const nearestEmpty = (from) => {
    const zone = zoneMap.get(from.zoneCode)
    const g = goldenLevels(zone.levels)
    let best = null
    for (let col = 1; col <= zone.cols; col += 1) {
      for (let level = g.min; level <= g.max; level += 1) {
        const key = formatCellCode(zone.code, col, level)
        if (blocked.has(key) || taken.has(key) || reserved.has(key)) continue
        const distance = Math.abs(col - from.col) * 10 + Math.abs(level - from.level)
        if (!best || distance < best.distance) best = { zoneCode: zone.code, col, level, distance }
      }
    }
    return best && { zoneCode: best.zoneCode, col: best.col, level: best.level }
  }

  const moveDown = []
  for (const id of fast) {
    const list = byProduct.get(id)
    if (list.some(golden)) continue
    const from = list[0]
    const target = nearestEmpty(from)
    let swapWith = null
    if (target) reserved.add(cellKey(target))
    else {
      const candidate = idle
        .filter((r) => r.placement.zoneCode === from.zoneCode && !swapped.has(r.placement.id))
        .sort((a, b) => Math.abs(a.placement.col - from.col) - Math.abs(b.placement.col - from.col))[0]
      if (candidate) {
        swapped.add(candidate.placement.id)
        swapWith = candidate
      }
    }
    moveDown.push({ product: productMap.get(id), picks: picksOf(id), from, target, swapWith })
  }

  return { moveDown, idleGolden: idle, fastCount: fast.length }
}
