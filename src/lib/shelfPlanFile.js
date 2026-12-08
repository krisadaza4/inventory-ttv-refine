// ดาวน์โหลดผังชั้นวางเป็นไฟล์ shelf-plan.html เปิดดู/แก้ในเบราว์เซอร์ได้โดยไม่ต้องเข้าแอป
// แม่แบบอยู่ที่ src/assets/shelf-plan-template.html แอปเติมข้อมูลแทน SNAPSHOT_MARKER
import { formatThaiDateTime } from './dateFormat.js'
import { CELL_COLORS, NO_COLOR, cellKey } from './shelf.js'
import { aisleViewReversed } from './shelf3d.js'

export const SNAPSHOT_MARKER = '/*SHELF_SNAPSHOT*/null'

// สีในแอป → ค่าในไฟล์: '#rrggbb' คงเดิม, 'none' → 'n', 'gray' → 'g', '0'..'359' → เลข hue
const fileColor = (color) => {
  if (color === 'gray') return 'g'
  if (color === NO_COLOR) return 'n'
  if (typeof color === 'string' && color.startsWith('#')) return color
  const n = Number(color)
  return color !== null && color !== '' && Number.isInteger(n) ? n : undefined
}

// ข้อมูลในไฟล์: cfg ต่อโซน, ชื่อ/สีช่อง, สินค้าต่อช่อง (ชื่อ = รหัสสินค้า ถ้าไม่มีใช้ชื่อสินค้า)
export function shelfPlanSnapshot({ zones, cells, placements, productMap, now = new Date() }) {
  const cfg = {}
  const removedByZone = new Map(zones.map((z) => [z.code, {}]))
  const labels = {}
  const colors = {}
  for (const cell of cells) {
    const key = cellKey(cell)
    const removed = removedByZone.get(cell.zoneCode)
    if (cell.removed && removed) removed[key] = 1
    if (cell.label) labels[key] = cell.label
    const color = fileColor(cell.color)
    if (color !== undefined) colors[key] = color
  }
  for (const zone of zones) {
    cfg[zone.code] = {
      cols: zone.cols,
      lv: zone.levels,
      grp: 2,
      off: 0,
      gaps: [...zone.gapAfter],
      removed: removedByZone.get(zone.code),
      mirror: aisleViewReversed(zone),
    }
  }

  const zoneCodes = new Set(zones.map((z) => z.code))
  const data = {}
  const sorted = [...placements].filter((p) => zoneCodes.has(p.zoneCode)).sort((a, b) => cellKey(a).localeCompare(cellKey(b)))
  for (const p of sorted) {
    const product = productMap.get(p.productId)
    const name = product?.sku || product?.name || 'ไม่พบสินค้า'
    const key = cellKey(p)
    ;(data[key] ??= []).push({ name, qty: p.qty ?? null })
  }

  const palette = CELL_COLORS.map((c) => [c.value, c.label])
  return { id: now.toISOString(), date: formatThaiDateTime(now), cfg, labels, colors, palette, data }
}

// JSON ที่ฝังใน <script> ได้ปลอดภัย (กัน </script> และตัวขึ้นบรรทัดที่ JS เก่าอ่านไม่ได้)
// เขียนเป็นรหัส u+xxxx ใน JSON (ไม่ใช้ตัวอักษรจริง) สำหรับ <, U+2028, U+2029
const escapeChar = (ch) => String.fromCharCode(92) + 'u' + ch.charCodeAt(0).toString(16).padStart(4, '0')
const UNSAFE = ['<', String.fromCharCode(0x2028), String.fromCharCode(0x2029)]
const scriptJson = (value) => UNSAFE.reduce((text, ch) => text.replaceAll(ch, escapeChar(ch)), JSON.stringify(value))

export function shelfPlanHtml(template, snapshot) {
  if (!template.includes(SNAPSHOT_MARKER)) throw new Error('แม่แบบผังชั้นวางไม่ถูกต้อง')
  return template.replace(SNAPSHOT_MARKER, () => scriptJson(snapshot))
}

export const shelfPlanFileName = (isoDate) => `shelf-plan-${isoDate}.html`
