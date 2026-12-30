import { LOT_SOURCE_LABEL } from './costs.js'
import { bangkokParts, formatThaiDate, formatThaiDateTime } from './dateFormat.js'
import { MONTH_LABELS, toBuddhistYear } from './monthlySales.js'
import { MOVEMENT_LABEL, STOCK_STATUS, getStockStatus, signedQuantity, totalQty } from './stockRules.js'

// ตารางสำหรับ write-excel-file: แถว = array ของ cell { value, type, ... }
// รหัส/บาร์โค้ดเป็นข้อความเสมอ ไม่ให้ Excel ตัดเลข 0 ข้างหน้าหรือแปลงเป็นเลขยกกำลัง

const STOCK_LABEL = {
  [STOCK_STATUS.OUT]: 'หมด',
  [STOCK_STATUS.LOW]: 'ใกล้หมด',
  [STOCK_STATUS.OK]: 'ปกติ',
}

const QUANTITY_FORMAT = '#,##0.##'

const header = (labels) => labels.map((value) => ({ value, type: String, fontWeight: 'bold' }))
const text = (value) => ({ value: value ?? '', type: String })
const number = (value) => ({ value: Number(value), type: Number, format: QUANTITY_FORMAT })
const optionalNumber = (value) => (value === null || value === undefined ? text('') : number(value))

export function productSheet(products) {
  return [
    header(['รหัสสินค้า', 'บาร์โค้ด', 'ชื่อสินค้า', 'หมวดหมู่', 'หมวดย่อย', 'หน่วย', 'โลเคชั่น', 'คงเหลือ (ของดี)', 'รอซ่อม', 'จุดสั่งซื้อ', 'ขายเฉลี่ย/เดือน', 'สถานะสต็อก', 'การใช้งาน']),
    ...products.map((p) => [
      text(p.sku),
      text(p.barcode),
      text(p.name),
      text(p.category),
      text(p.subcategory),
      text(p.unit),
      text(p.location),
      number(p.onHand),
      number(p.repairQty ?? 0),
      number(p.reorderPoint),
      optionalNumber(p.avgMonthlySales),
      text(STOCK_LABEL[getStockStatus(p.onHand, p.reorderPoint)]),
      text(p.active ? 'ใช้งาน' : 'ปิดใช้งาน'),
    ]),
  ]
}

// คอลัมน์ "เวลา": เวลาที่กดบันทึก (เวลาไทย) เช่น 15:55 ถ้าบันทึกย้อนหลังคนละวันกับวันที่ของรายการ
// ใส่วันที่บันทึกด้วย เช่น "9 ต.ค. 2569 08:10" (เหมือนหน้าประวัติ)
function recordedTime(m) {
  const parts = bangkokParts(m.createdAt)
  if (!parts) return ''
  return parts.date === m.movementDate ? parts.time : formatThaiDateTime(m.createdAt)
}

export function movementSheet(movements) {
  return [
    header(['วันที่', 'เวลา', 'รหัสสินค้า', 'ชื่อสินค้า', 'ประเภท', 'จำนวน (+/−)', 'คงเหลือ', 'หน่วย', 'ผู้บันทึก', 'หมายเหตุ', 'หมวดหมู่']),
    ...movements.map((m) => [
      text(formatThaiDate(m.movementDate)),
      text(recordedTime(m)),
      text(m.productSku),
      text(m.productName),
      text(MOVEMENT_LABEL[m.type]),
      number(signedQuantity(m.type, m.quantity)),
      optionalNumber(m.balance),
      text(m.unit),
      text(m.recordedByName),
      text(m.note),
      text(m.productCategory),
    ]),
  ]
}

// สรุปการเบิกออกช่วงเช้า-บ่าย: { rows, total } จาก summarizeIssues
export function issueSummarySheet({ rows, total }, { byRecorder = false } = {}) {
  const cols = ['รหัสสินค้า', 'ชื่อสินค้า', ...(byRecorder ? ['ผู้บันทึก'] : []), 'เช้า', 'บ่าย', 'รวม', 'หน่วย']
  const sheet = [
    header(cols),
    ...rows.map((r) => [
      text(r.sku),
      text(r.name),
      ...(byRecorder ? [text(r.recorder)] : []),
      number(r.morning),
      number(r.afternoon),
      number(r.total),
      text(r.unit),
    ]),
  ]
  if (total) {
    sheet.push([
      text('รวมทั้งหมด'),
      text(''),
      ...(byRecorder ? [text('')] : []),
      number(total.morning),
      number(total.afternoon),
      number(total.total),
      text(total.unit),
    ])
  }
  return sheet
}

// สต็อกปัจจุบันในไฟล์ยอดขาย (คอลัมน์เดียวกับหน้าจอ)
const STOCK_HEADS = ['คงเหลือ', 'รอซ่อม', 'ยอดรวม']
const stockCells = (p) => [number(p.onHand), number(p.repairQty), number(totalQty(p))]

// ยอดขายรายเดือน: rows จาก buildSalesRows (เดือนที่ไม่มีข้อมูลเป็นช่องว่าง)
export function monthlySalesSheet(rows) {
  return [
    header(['รหัสสินค้า', 'ชื่อสินค้า', ...STOCK_HEADS, ...MONTH_LABELS, 'รวม', 'เฉลี่ย/เดือน']),
    ...rows.map((r) => [
      text(r.product.sku),
      text(r.product.name),
      ...stockCells(r.product),
      ...r.months.map((q) => (q === null ? text('') : number(q))),
      number(r.total),
      number(r.average),
    ]),
  ]
}

// ต้นทุนสินค้า: คงเหลือในระบบ × ราคาของแต่ละล็อต (ยังไม่มีทุน = ช่องว่าง)
const MONEY_FORMAT = '#,##0.00'
const money = (value) => (value === null || value === undefined ? text('') : { value: Number(value), type: Number, format: MONEY_FORMAT })
const unitCost = (value) => (value === null ? text('') : { value, type: Number, format: '#,##0.00##' })

export function costSheet(rows) {
  return [
    header(['รหัสสินค้า', 'ชื่อสินค้า', 'หมวดหมู่', 'หน่วย', 'ทุนต่ำสุด', 'ทุนสูงสุด', 'ล็อตที่เหลือ', 'คงเหลือ', 'เกินจำนวนรับเข้า', 'มูลค่าคงเหลือ', 'รอซ่อม', 'มูลค่ารอซ่อม']),
    ...rows.map((r) => [
      text(r.product.sku),
      text(r.product.name),
      text(r.product.subcategory ? `${r.product.category} › ${r.product.subcategory}` : r.product.category),
      text(r.product.unit),
      unitCost(r.minCost),
      unitCost(r.maxCost),
      r.hasCost ? number(r.liveLots) : text('ยังไม่มีทุน'),
      number(r.product.onHand),
      number(r.extraQty),
      money(r.value),
      number(r.product.repairQty),
      money(r.repairValue),
    ]),
  ]
}

// 1 แถวต่อ 1 ล็อต + แถว "เกินจำนวนรับเข้า" (ราคาเฉลี่ย) รวมมูลค่าแล้วเท่ากับแผ่นรายสินค้า
export function costLotsSheet(rows) {
  return [
    header(['รหัสสินค้า', 'ชื่อสินค้า', 'หน่วย', 'วันที่ล็อต', 'เลขล็อต', 'รับเข้า', 'เบิกออก', 'เหลือ', 'ทุน/หน่วย', 'มูลค่า', 'ที่มา', 'หมายเหตุ']),
    ...rows.flatMap((r) => {
      const first = [text(r.product.sku), text(r.product.name), text(r.product.unit)]
      const lots = r.lots.map((l) => [
        ...first,
        text(formatThaiDate(l.lotDate)),
        text(l.lotNo),
        optionalNumber(l.qty),
        optionalNumber(l.issued),
        number(l.remaining),
        unitCost(l.unitCost),
        money(l.value),
        text(LOT_SOURCE_LABEL[l.source] ?? l.source),
        text(l.note),
      ])
      if (r.extraQty > 0) {
        lots.push([...first, text(''), text(''), text(''), text(''), number(r.extraQty), unitCost(r.extraCost), money(r.extraValue), text('ราคาเฉลี่ย'), text('เกินจำนวนรับเข้า')])
      }
      return lots
    }),
  ]
}

export function costCategorySheet(groups) {
  return [
    header(['หมวดหมู่', 'จำนวนสินค้า', 'มีทุนแล้ว', 'มูลค่าคงเหลือ', 'มูลค่ารอซ่อม']),
    ...groups.map((g) => [text(g.category), number(g.count), number(g.withCost), money(g.stockValue), money(g.repairValue)]),
  ]
}

// ยอดเบิกออกตามช่วงวันที่ (หน้ายอดขายรายเดือน เมื่อเลือกวันที่)
export function issueRangeSheet(rows) {
  return [
    header(['รหัสสินค้า', 'ชื่อสินค้า', ...STOCK_HEADS, 'เบิกออก', 'จำนวนครั้ง', 'เฉลี่ย/วัน']),
    ...rows.map((r) => [
      text(r.product.sku),
      text(r.product.name),
      ...stockCells(r.product),
      number(r.total),
      number(r.count),
      r.perDay === null ? text('') : number(r.perDay),
    ]),
  ]
}

// สำรองข้อมูลทั้งหมด (admin) เป็นไฟล์เดียวหลายแผ่นงาน: สินค้า (รวมที่ปิดใช้งาน) / ประวัติ / ยอดขายรายเดือน
// สินค้ามีรหัสเดิม ไฟล์รูป และรหัสระบบเพิ่ม เพื่อใช้กู้คืนหรือตรวจสอบภายหลัง
export function backupSheets({ products, movements, sales }) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const productRows = productSheet(products).map((row, i) => {
    if (i === 0) return [...row, ...header(['รหัสเดิม', 'ไฟล์รูป', 'รหัสระบบ'])]
    const p = products[i - 1]
    return [...row, text(p.legacySku), text(p.imagePath), text(p.id)]
  })
  const salesRows = [
    header(['รหัสสินค้า', 'ชื่อสินค้า', 'ปี (พ.ศ.)', 'เดือน', 'จำนวน']),
    ...sales.map((s) => {
      const p = byId.get(s.productId)
      return [
        text(p?.sku ?? s.productId),
        text(p?.name),
        number(toBuddhistYear(s.year)),
        text(MONTH_LABELS[s.month - 1]),
        number(s.quantity),
      ]
    }),
  ]
  return [
    { data: productRows, sheet: 'สินค้า', stickyRowsCount: 1 },
    { data: movementSheet(movements), sheet: 'ประวัติ', stickyRowsCount: 1 },
    { data: salesRows, sheet: 'ยอดขายรายเดือน', stickyRowsCount: 1 },
  ]
}

// kind: 'products' | 'movements' | 'backup', today: 'YYYY-MM-DD'
export function exportFileName(kind, today) {
  return `inventory-${kind}-${today}.xlsx`
}

// ผังชั้นวาง: สรุปสินค้าในผัง (rows จาก summarizeShelf, codeOf = แปลง placement เป็นรหัสช่อง)
export function shelfSheet(rows, codeOf) {
  return [
    header(['รหัสสินค้า', 'ชื่อสินค้า', 'หน่วย', 'คงเหลือในระบบ', 'รวมในผัง', 'ต่าง (ผัง − ระบบ)', 'จำนวนช่อง', 'ตำแหน่ง (จำนวน)']),
    ...rows.map((r) => [
      text(r.product.sku),
      text(r.product.name),
      text(r.product.unit),
      number(r.product.onHand),
      optionalNumber(r.placed),
      optionalNumber(r.gap),
      number(r.placements.length),
      text(r.placements.map((p) => (p.qty === null ? codeOf(p) : `${codeOf(p)} (${p.qty})`)).join(', ')),
    ]),
  ]
}

// วิเคราะห์ผังชั้นวาง: แผ่น "เบิกบ่อย" / "คำแนะนำจัดวาง" / "การใช้ช่อง" (codeOf = แปลง placement/ช่อง เป็นรหัสช่อง)
export function shelfAnalyticsSheets({ movers, advice, usage, period }, codeOf) {
  const moverRows = [
    header(['อันดับ', 'รหัสสินค้า', 'ชื่อสินค้า', `ครั้งที่เบิก (${period} วัน)`, 'จำนวนที่เบิก', 'คงเหลือ', 'ตำแหน่ง']),
    ...movers.map((r, i) => [
      number(i + 1),
      text(r.product.sku),
      text(r.product.name),
      number(r.picks),
      number(r.qty),
      number(r.product.onHand),
      text(r.placements.length ? r.placements.map(codeOf).join(', ') : 'ยังไม่อยู่ในผัง'),
    ]),
  ]
  const adviceRows = [
    header(['คำแนะนำ', 'รหัสสินค้า', 'ชื่อสินค้า', `ครั้งที่เบิก (${period} วัน)`, 'อยู่ที่', 'ย้ายไป / สลับกับ']),
    ...advice.moveDown.map((m) => [
      text('ขายเร็วแต่อยู่ชั้นหยิบยาก'),
      text(m.product.sku),
      text(m.product.name),
      number(m.picks),
      text(codeOf(m.from)),
      text(m.target ? `ช่องว่าง ${codeOf(m.target)}` : m.swapWith ? `สลับกับ ${m.swapWith.product.sku} ที่ ${codeOf(m.swapWith.placement)}` : 'ไม่มีช่องว่างชั้นหยิบง่ายในโซน'),
    ]),
    ...advice.idleGolden.map((r) => [text('ไม่มีการเบิกแต่อยู่ชั้นหยิบง่าย'), text(r.product.sku), text(r.product.name), number(0), text(codeOf(r.placement)), text('')]),
  ]
  const usageRows = [
    header(['โซน', 'ชื่อโซน', 'ช่องที่ใช้', 'ช่องทั้งหมด', 'ใช้ไป (%)']),
    ...usage.map((u) => [text(u.zone.code), text(u.zone.name), number(u.used), number(u.total), number(Math.round(u.ratio * 1000) / 10)]),
  ]
  return [
    { data: moverRows, sheet: 'เบิกบ่อย', stickyRowsCount: 1 },
    { data: adviceRows, sheet: 'คำแนะนำจัดวาง', stickyRowsCount: 1 },
    { data: usageRows, sheet: 'การใช้ช่อง', stickyRowsCount: 1 },
  ]
}
