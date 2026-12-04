// ผังชั้นวางสินค้า (supabase/migration_shelf_map.sql, docs/shelf-map-plan.md)
// รหัสช่อง = โซน-คอลัมน์-ชั้น เช่น A-01-6 (คอลัมน์ 2 หลักเสมอ ชั้น 1 = ล่างสุด)

export const MAX_COLS = 60
export const MAX_LEVELS = 12
export const DEFAULT_ZONE = { cols: 12, levels: 6 }

// สีที่เลือกเองได้ (hue) + เทา ค่า null = สีอัตโนมัติตามชื่อสินค้า
export const CELL_COLORS = [
  { value: '0', label: 'แดง' },
  { value: '25', label: 'ส้ม' },
  { value: '50', label: 'เหลือง' },
  { value: '95', label: 'เขียว' },
  { value: '170', label: 'เขียวน้ำทะเล' },
  { value: '200', label: 'ฟ้า' },
  { value: '230', label: 'น้ำเงิน' },
  { value: '270', label: 'ม่วง' },
  { value: '320', label: 'ชมพู' },
  { value: 'gray', label: 'เทา' },
]

const pad2 = (n) => String(n).padStart(2, '0')

export function formatCellCode(zoneCode, col, level) {
  return `${zoneCode}-${pad2(col)}-${level}`
}

export const cellKey = (p) => formatCellCode(p.zoneCode, p.col, p.level)

const CODE_PATTERN = /([A-Za-z]{1,2})\s*-?\s*(\d{1,2})\s*-\s*(\d{1,2})/

function toCell(match) {
  const col = Number(match[2])
  const level = Number(match[3])
  if (col < 1 || level < 1) return null
  return { zoneCode: match[1].toUpperCase(), col, level }
}

// รับ "A-01-6", "a-1-6", "A01-6", "A-01-06" คืน { zoneCode, col, level } หรือ null
export function parseCellCode(text) {
  const match = String(text ?? '').trim().match(new RegExp(`^${CODE_PATTERN.source}$`))
  return match ? toCell(match) : null
}

// ค่า location เดิม (ข้อความอิสระ) แปลงได้เฉพาะที่มีรหัสช่องครบ เช่น "แร็ค A-01-6" ค่าอย่าง "แลค A4" ไม่มีชั้น คืน null
export function parseLegacyLocation(text) {
  const match = String(text ?? '').match(CODE_PATTERN)
  return match ? toCell(match) : null
}

export function isInsideZone(zone, col, level) {
  return Boolean(zone) && col >= 1 && col <= zone.cols && level >= 1 && level <= zone.levels
}

// ทางเดินคั่นทุก group คอลัมน์ (offset เลื่อนจุดแบ่ง) เหมือนปุ่ม "แร็คติดกัน 2/3 อัน" ในผังเดิม
export function defaultGaps(cols, group = 2, offset = 0) {
  const gaps = []
  for (let c = 1; c < cols; c += 1) if ((c + offset) % group === 0) gaps.push(c)
  return gaps
}

// ตำแหน่งใน CSS grid: คอลัมน์ c อยู่ที่ positions[c] ช่องทางเดินแทรกหลังคอลัมน์ใน gapAfter
// reversed = เรียงคอลัมน์จากมากไปน้อย (ซ้าย → ขวา) order = เลขคอลัมน์ตามลำดับที่เห็นจากซ้าย
// gapKeys[i] = ทางเดินทางขวาของคอลัมน์ order[i] เก็บเป็นเลขคอลัมน์ที่น้อยกว่าของคู่เสมอ (ตรงกับ gapAfter) 0 = คอลัมน์ขวาสุด
export function gridLayout(zone, cellWidth = 84, gapWidth = 18, reversed = false) {
  const gaps = new Set(zone.gapAfter ?? [])
  const order = Array.from({ length: zone.cols }, (_, i) => (reversed ? zone.cols - i : i + 1))
  const gapKeys = order.map((c, i) => (i < order.length - 1 ? Math.min(c, order[i + 1]) : 0))
  const positions = []
  const tracks = []
  let gapCount = 0
  order.forEach((c, i) => {
    tracks.push(`minmax(${cellWidth}px, 1fr)`)
    positions[c] = tracks.length
    if (gapKeys[i] && gaps.has(gapKeys[i])) {
      tracks.push(`${gapWidth}px`)
      gapCount += 1
    }
  })
  return { order, gapKeys, positions, template: tracks.join(' '), minWidth: zone.cols * cellWidth + gapCount * gapWidth }
}

// เก็บค่าก่อนแก้ไว้ย้อนกลับ ล่าสุดอยู่ท้าย เก็บไม่เกิน limit ครั้ง (ตัดของเก่าสุดทิ้ง)
export const UNDO_LIMIT = 50
export function pushUndo(stack, item, limit = UNDO_LIMIT) {
  return [...stack, item].slice(-limit)
}

export function toggleGap(zone, col) {
  const gaps = new Set(zone.gapAfter ?? [])
  if (gaps.has(col)) gaps.delete(col)
  else gaps.add(col)
  return [...gaps].filter((g) => g >= 1 && g < zone.cols).sort((a, b) => a - b)
}

// สีอัตโนมัติจากชื่อสินค้า (สูตรเดียวกับผังเดิม ช่องเดิมได้สีเดิม)
export function cellHue(name) {
  let h = 0
  for (const ch of String(name ?? '').toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

export function cellsByKey(cells) {
  const map = new Map()
  for (const cell of cells) map.set(cellKey(cell), cell)
  return map
}

// ช่องที่ไม่มีค่าอะไรเลย = ลบแถวทิ้งได้
export function isPlainCell(cell) {
  return !cell.label && !cell.color && !cell.removed
}

export function placementsByCell(placements) {
  const map = new Map()
  for (const p of placements) {
    const key = cellKey(p)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(p)
  }
  return map
}

const compareCell = (a, b) => cellKey(a).localeCompare(cellKey(b))

export function placementsByProduct(placements) {
  const map = new Map()
  for (const p of placements) {
    if (!map.has(p.productId)) map.set(p.productId, [])
    map.get(p.productId).push(p)
  }
  for (const list of map.values()) list.sort(compareCell)
  return map
}

// ผลรวมจำนวนในผัง: null เมื่อไม่มีช่องไหนใส่จำนวน
export function placedQuantity(list) {
  const withQty = list.filter((p) => p.qty !== null && p.qty !== undefined)
  if (withQty.length === 0) return null
  return Math.round(withQty.reduce((sum, p) => sum + Number(p.qty), 0) * 100) / 100
}

// ยอดในผังต่างจากคงเหลือในระบบเท่าไร (null = ไม่ได้ใส่จำนวน จึงไม่ตรวจ)
export function quantityGap(product, list) {
  const placed = placedQuantity(list)
  if (placed === null) return null
  return Math.round((placed - product.onHand) * 100) / 100
}

const normalize = (text) => String(text ?? '').trim().toLowerCase().replace(/\s+/g, ' ')

function matchesQuery(product, query) {
  const text = normalize(query)
  if (!text) return true
  return [product.sku, product.name, product.barcode].some((field) => normalize(field).includes(text))
}

// ตาราง "สรุปทั้งหมด": สินค้าที่อยู่ในผัง เรียงตามรหัส
export function summarizeShelf(products, placements, query = '') {
  const byProduct = placementsByProduct(placements)
  const rows = []
  for (const product of products) {
    const list = byProduct.get(product.id)
    if (!list || !matchesQuery(product, query)) continue
    rows.push({ product, placements: list, placed: placedQuantity(list), gap: quantityGap(product, list) })
  }
  return rows.sort((a, b) => a.product.sku.localeCompare(b.product.sku, 'th'))
}

// ช่องที่มีสินค้าตรงกับคำค้น
export function matchingCells(products, placements, query) {
  const keys = new Set()
  if (!normalize(query)) return keys
  const hit = new Set(products.filter((p) => matchesQuery(p, query)).map((p) => p.id))
  for (const p of placements) if (hit.has(p.productId)) keys.add(cellKey(p))
  return keys
}

// อัตราการใช้ช่องของโซน (ไม่นับช่องที่ลบออกจากผัง)
export function zoneUsage(zone, cells, placements) {
  let removed = 0
  for (const cell of cells) if (cell.zoneCode === zone.code && cell.removed && isInsideZone(zone, cell.col, cell.level)) removed += 1
  const used = new Set(placements.filter((p) => p.zoneCode === zone.code).map(cellKey)).size
  return { total: zone.cols * zone.levels - removed, used }
}

// --- นำเข้าจากผังเดิม (shelf-plan.html) ------------------------------------------

// รับข้อความ JSON: แบบเต็มจากปุ่ม "ส่งออกไปแอป" { layout, cfg, labels, colors } หรือเฉพาะ layout { "A-01-6": { name, qty } }
export function parseLegacyExport(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return { error: 'ข้อความไม่ใช่ JSON ที่ถูกต้อง' }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'รูปแบบข้อมูลไม่ถูกต้อง' }
  const full = 'layout' in data
  const result = {
    layout: (full ? data.layout : data) ?? {},
    cfg: (full ? data.cfg : null) ?? {},
    labels: (full ? data.labels : null) ?? {},
    colors: (full ? data.colors : null) ?? {},
  }
  if (typeof result.layout !== 'object') return { error: 'รูปแบบข้อมูลไม่ถูกต้อง' }
  return { data: result, error: null }
}

// ตัดขีด ช่องว่าง และเครื่องหมายออก: "GL 702 T" / "GL-702T" / "gl702t" ถือเป็นชื่อเดียวกัน
const compactKey = (text) => normalize(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, '')

// หา: รหัส → รหัสเดิม → ชื่อ (ตรงตัว) แล้วค่อยเทียบแบบตัดขีด/ช่องว่าง
// แบบหลังรับเฉพาะกรณีที่ตรงกับสินค้าเพียงตัวเดียว กันจับคู่ผิดตัว
function productFinder(products) {
  const bySku = new Map()
  const byName = new Map()
  const byCompact = new Map()
  const addCompact = (text, p) => {
    const key = compactKey(text)
    if (!key) return
    const found = byCompact.get(key) ?? new Set()
    found.add(p)
    byCompact.set(key, found)
  }
  for (const p of products) {
    for (const sku of [p.sku, p.legacySku]) {
      if (!sku) continue
      if (!bySku.has(normalize(sku))) bySku.set(normalize(sku), p)
      addCompact(sku, p)
    }
    if (!byName.has(normalize(p.name))) byName.set(normalize(p.name), p)
    addCompact(p.name, p)
  }
  return (text) => {
    const exact = bySku.get(normalize(text)) ?? byName.get(normalize(text))
    if (exact) return { product: exact }
    const loose = byCompact.get(compactKey(text))
    if (!loose) return { product: null }
    return loose.size === 1 ? { product: [...loose][0] } : { product: null, ambiguous: true }
  }
}

const sameZoneShape = (a, b) => a.cols === b.cols && a.levels === b.levels && a.gapAfter.join() === b.gapAfter.join()

const legacyColor = (value) => {
  if (value === 'g') return 'gray'
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 && n < 360 ? String(n) : null
}

// แปลงข้อมูลผังเดิมเป็นรายการที่จะบันทึก
// zones = โซนในแอปตอนนี้ คืน { zones (ขนาด/ทางเดินใหม่), cells, placements, unmatched }
export function planLegacyImport(data, products, zones) {
  const find = productFinder(products)
  const zoneMap = new Map(zones.map((z) => [z.code, { ...z }]))

  const zoneUpdates = []
  for (const [code, cfg] of Object.entries(data.cfg ?? {})) {
    if (!/^[A-Z]{1,2}$/.test(code) || !cfg) continue
    const cols = Math.min(MAX_COLS, Math.max(1, Number(cfg.cols) || DEFAULT_ZONE.cols))
    const levels = Math.min(MAX_LEVELS, Math.max(1, Number(cfg.lv) || DEFAULT_ZONE.levels))
    const gapAfter = Array.isArray(cfg.gaps)
      ? cfg.gaps.map(Number).filter((g) => Number.isInteger(g) && g >= 1 && g < cols).sort((a, b) => a - b)
      : defaultGaps(cols, Number(cfg.grp) || 2, Number(cfg.off) || 0)
    const current = zoneMap.get(code)
    const zone = { code, name: current?.name ?? '', cols, levels, gapAfter, sortOrder: current?.sortOrder ?? zoneMap.size + 1, isNew: !current }
    zoneMap.set(code, zone)
    if (!current || !sameZoneShape(current, zone)) zoneUpdates.push(zone)
  }

  const cellMap = new Map()
  const cellFor = (cell) => {
    const key = cellKey(cell)
    if (!cellMap.has(key)) cellMap.set(key, { ...cell, label: '', color: null, removed: false })
    return cellMap.get(key)
  }
  const inside = (cell) => cell && isInsideZone(zoneMap.get(cell.zoneCode), cell.col, cell.level)

  for (const [code, label] of Object.entries(data.labels ?? {})) {
    const cell = parseCellCode(code)
    const text = String(label ?? '').trim().slice(0, 30)
    if (inside(cell) && text && text !== formatCellCode(cell.zoneCode, cell.col, cell.level)) cellFor(cell).label = text
  }
  for (const [code, value] of Object.entries(data.colors ?? {})) {
    const cell = parseCellCode(code)
    const color = legacyColor(value)
    if (inside(cell) && color) cellFor(cell).color = color
  }
  for (const [code, cfg] of Object.entries(data.cfg ?? {})) {
    for (const removedCode of Object.keys(cfg?.removed ?? {})) {
      const cell = parseCellCode(removedCode)
      if (inside(cell) && cell.zoneCode === code && !data.layout?.[removedCode]) cellFor(cell).removed = true
    }
  }

  const placements = []
  const unmatched = []
  for (const [code, item] of Object.entries(data.layout ?? {})) {
    const name = String(item?.name ?? '').trim()
    const qty = Number(item?.qty)
    const cell = parseCellCode(code)
    const base = { code, name, qty: Number.isFinite(qty) ? qty : null }
    if (!cell) unmatched.push({ ...base, reason: 'รหัสช่องไม่ถูกต้อง' })
    else if (!inside(cell)) unmatched.push({ ...base, reason: 'ช่องอยู่นอกผัง' })
    else if (cellMap.get(cellKey(cell))?.removed) unmatched.push({ ...base, reason: 'ช่องถูกลบออกจากผัง' })
    else {
      const { product, ambiguous } = find(name)
      if (!product) unmatched.push({ ...base, reason: ambiguous ? 'ตรงกับสินค้าหลายรายการ' : 'ไม่พบสินค้าในระบบ' })
      else placements.push({ ...cell, productId: product.id, product, qty: base.qty !== null && base.qty >= 0 ? base.qty : null })
    }
  }

  return {
    zones: zoneUpdates,
    cells: [...cellMap.values()].filter((c) => !isPlainCell(c)),
    placements: placements.sort(compareCell),
    unmatched: unmatched.sort((a, b) => a.code.localeCompare(b.code)),
  }
}

// สินค้าที่ location เดิมเป็นรหัสช่อง และยังไม่ได้อยู่ในผัง
export function planLocationImport(products, zones, placements) {
  const zoneMap = new Map(zones.map((z) => [z.code, z]))
  const placed = new Set(placements.map((p) => p.productId))
  const ready = []
  const skipped = []
  for (const product of products) {
    if (!product.location || placed.has(product.id)) continue
    const cell = parseLegacyLocation(product.location)
    if (cell && isInsideZone(zoneMap.get(cell.zoneCode), cell.col, cell.level)) ready.push({ ...cell, productId: product.id, product, qty: null })
    else skipped.push(product)
  }
  return { placements: ready.sort(compareCell), skipped }
}

// ช่องจำนวนในผัง: ว่าง = null (ไม่ระบุ), ตัวเลข ≥ 0 ทศนิยมไม่เกิน 2 ตำแหน่ง, อย่างอื่น = undefined (ไม่ถูกต้อง)
export function parsePlacementQty(text) {
  const value = String(text ?? '').trim().replace(/,/g, '')
  if (value === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return undefined
  return Number(value)
}

// รหัสโซนถัดไปที่ยังไม่มี (A..Z แล้ว AA..)
export function nextZoneCode(zones) {
  const used = new Set(zones.map((z) => z.code))
  for (let i = 0; i < 26; i += 1) {
    const code = String.fromCharCode(65 + i)
    if (!used.has(code)) return code
  }
  for (let i = 0; i < 26; i += 1) {
    const code = `A${String.fromCharCode(65 + i)}`
    if (!used.has(code)) return code
  }
  return ''
}
