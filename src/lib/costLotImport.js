// นำเข้าต้นทุนต่อล็อตจากไฟล์รายงานรับสินค้าของฝ่ายบัญชี (Product-Cost-….xlsx)
// อ่านเฉพาะ รหัส วันที่ เลขที่เอกสาร เลขล็อต จำนวน ราคา และรหัสผู้จำหน่าย (ไม่อ่านชื่อผู้จำหน่าย)

export const COST_FILE_ERROR = {
  NO_HEADER: 'ไม่พบหัวตาราง "รหัสสินค้า EX." และ "รหัสสินค้า IN." กรุณาใช้ไฟล์ต้นทุนของฝ่ายบัญชี',
  NO_COLUMN: 'หัวตารางไม่ครบ ไม่พบ',
}

// รหัสในไฟล์ที่ฝ่ายบัญชียืนยันว่าคือสินค้าตัวไหน (2026-12-29) ใช้ก่อนการเทียบรหัสอัตโนมัติ
// GL703B: ไฟล์เขียนรหัสในระบบเป็น GL-703T (ชื่อของล็อตถัดไป) แต่ของล็อตนี้คือ GL-703B
export const EXPRESS_CODE_ALIAS = {
  GL703B: 'GL-703B',
  WX104Y: 'WX-104',
  VAKB5: 'VAKB5-C',
}

// รหัสเดียวกันแต่คนละสินค้าตามผู้จำหน่าย ใช้ก่อน EXPRESS_CODE_ALIAS
// PU0092 = ไฟล์ Product-Cost-K: VAKB5 คือ VAKB5-K (ผู้ใช้ยืนยัน 2026-12-29)
export const SUPPLIER_CODE_ALIAS = {
  PU0092: { VAKB5: 'VAKB5-K' },
}

export const ISSUE = { NO_PRODUCT: 'no-product', NO_PRICE: 'no-price', ZERO_PRICE: 'zero-price', NO_DATE: 'no-date', BAD_QTY: 'bad-qty' }

export const ISSUE_LABEL = {
  [ISSUE.NO_PRODUCT]: 'ไม่มีรหัสนี้ในระบบ',
  [ISSUE.NO_PRICE]: 'ไม่มีราคาในไฟล์',
  [ISSUE.ZERO_PRICE]: 'ราคา 0 บาท (ถ้าเป็นของแถมจริง เพิ่มล็อตเองได้)',
  [ISSUE.NO_DATE]: 'ไม่มีวันที่',
  [ISSUE.BAD_QTY]: 'จำนวนไม่ถูกต้อง',
}

const cellText = (v) => (v === null || v === undefined || v instanceof Date ? '' : String(v).replace(/\s+/g, ' ').trim())
const cellNumber = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const text = cellText(v).replace(/,/g, '')
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null
}
const round = (n, digits) => (n === null ? null : Math.round(n * 10 ** digits) / 10 ** digits)

// เทียบรหัสโดยไม่สน - ช่องว่าง และตัวพิมพ์เล็กใหญ่: AP001B = AP-001B, AP-001-A01 = AP001-A01
export const looseCode = (code) => cellText(code).replace(/[-\s]/g, '').toUpperCase()

// วันที่จาก Excel → 'YYYY-MM-DD' (ค.ศ.)
// พิมพ์ปี พ.ศ. 4 หลัก (2568) → ลบ 543 | พิมพ์ พ.ศ. 2 หลัก (69) Excel เก็บเป็น 1969 → พ.ศ. 2569
export function fileDate(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null
  let year = value.getUTCFullYear()
  if (year > 2400) year -= 543
  else if (year >= 1930 && year < 2000) year += 600 - 543
  const mm = String(value.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(value.getUTCDate()).padStart(2, '0')
  return `${year}-${mm}-${dd}`
}

function findColumns(rows) {
  const top = rows.findIndex((r) => {
    const cells = r.map(cellText)
    return cells.includes('รหัสสินค้า EX.') && cells.includes('รหัสสินค้า IN.')
  })
  if (top === -1) return { error: COST_FILE_ERROR.NO_HEADER }
  const head = rows[top].map(cellText)
  const sub = (rows[top + 1] ?? []).map(cellText)
  const balance = head.indexOf('คงเหลือ')
  const inBalance = (title) => (balance === -1 ? -1 : sub.indexOf(title, balance))
  const col = {
    supplier: head.indexOf('รหัสผู้จำหน่าย'),
    date: head.indexOf('วันที่'),
    doc: head.indexOf('เลขที่'),
    bill: head.indexOf('เลขที่บิล'),
    ex: head.indexOf('รหัสสินค้า EX.'),
    sku: head.indexOf('รหัสสินค้า IN.'),
    name: head.indexOf('รายละเอียด'),
    qty: head.indexOf('จำนวน'),
    landed: sub.indexOf('EXP.'),
    lotNo: inBalance('Lot No.'),
    lotDate: inBalance('ว.ด.ป.'),
    lotPrice: inBalance('ราคาต่อหน่วย'),
  }
  const required = { วันที่: col.date, จำนวน: col.qty, 'ราคาก่อน VAT (EXP.)': col.landed, 'คงเหลือ › Lot No.': col.lotNo, 'คงเหลือ › ว.ด.ป.': col.lotDate, 'คงเหลือ › ราคาต่อหน่วย': col.lotPrice }
  const missing = Object.keys(required).filter((k) => required[k] === -1)
  if (missing.length > 0) return { error: `${COST_FILE_ERROR.NO_COLUMN} ${missing.join(', ')}` }
  return { col, first: top + 2, error: null }
}

// rows = แถวจาก read-excel-file → { items, error } row ในผลเป็นเลขแถวของ Excel
// ราคา: ใช้ต้นทุนก่อน VAT ที่รวมค่าใช้จ่ายแล้ว (EXP.) ไม่มีจึงใช้ราคาในช่องล็อต
// วันที่: ยึดวันที่ของล็อต ไม่มีจึงใช้วันที่รับ
export function parseCostFile(rows) {
  const { col, first, error } = findColumns(rows)
  if (error) return { items: [], error }
  const seen = new Map()
  const items = []
  rows.slice(first).forEach((r, i) => {
    const ex = cellText(r[col.ex])
    const sku = cellText(r[col.sku])
    if (ex === '' && sku === '') return
    const receiptDate = fileDate(r[col.date])
    const lotPrice = round(cellNumber(r[col.lotPrice]), 4)
    const landed = round(cellNumber(r[col.landed]), 4)
    const lotNo = cellText(r[col.lotNo])
    const doc = cellText(r[col.doc]) || cellText(r[col.bill]) || lotNo
    // กุญแจไม่ใช้ราคา/จำนวน/วันที่ของล็อต: แก้ตัวเลขในไฟล์แล้วนำเข้าอีกครั้งยังรู้ว่าเป็นแถวเดิม
    const base = [looseCode(ex || sku), doc, receiptDate ?? ''].join('|')
    const nth = (seen.get(base) ?? 0) + 1
    seen.set(base, nth)
    items.push({
      row: first + 1 + i,
      supplier: col.supplier === -1 ? '' : cellText(r[col.supplier]),
      ex,
      sku,
      name: cellText(r[col.name]),
      lotDate: fileDate(r[col.lotDate]) ?? receiptDate,
      lotNo,
      qty: round(cellNumber(r[col.qty]), 2),
      unitCost: landed ?? lotPrice,
      // ราคาสองช่องในไฟล์ไม่ตรงกัน (เกิน 1 สตางค์) แจ้งให้ตรวจ แต่ยังนำเข้า
      otherPrice: landed !== null && lotPrice !== null && Math.abs(landed - lotPrice) > 0.01 ? lotPrice : null,
      importKey: nth === 1 ? base : `${base}|${nth}`,
    })
  })
  return { items, error: null }
}

// หาสินค้าของแถว: รหัสที่ยืนยันแล้ว → รหัส IN ตรงตัว → รหัส IN/EX เทียบแบบไม่สน "-" (ต้องตรงตัวเดียว)
export function createMatcher(products) {
  const exact = new Map(products.map((p) => [p.sku.toUpperCase(), p]))
  const loose = new Map()
  for (const p of products) {
    const key = looseCode(p.sku)
    loose.set(key, loose.has(key) ? null : p)
  }
  return ({ ex, sku, supplier }) => {
    const code = looseCode(ex || sku)
    const alias = SUPPLIER_CODE_ALIAS[looseCode(supplier)]?.[code] ?? EXPRESS_CODE_ALIAS[code]
    if (alias) return exact.get(alias.toUpperCase()) ?? null
    if (sku !== '') return exact.get(sku.toUpperCase()) ?? loose.get(looseCode(sku)) ?? loose.get(looseCode(ex)) ?? null
    return loose.get(looseCode(ex)) ?? null
  }
}

const issueOf = (item, product) => {
  if (!product) return ISSUE.NO_PRODUCT
  if (item.unitCost === null || item.unitCost < 0) return ISSUE.NO_PRICE
  if (item.unitCost === 0) return ISSUE.ZERO_PRICE
  if (!item.lotDate) return ISSUE.NO_DATE
  if (item.qty === null || item.qty <= 0) return ISSUE.BAD_QTY
  return null
}

// แถวที่ไม่นำเข้า รวมรหัสเดียวกัน + เหตุผลเดียวกันเป็นกลุ่ม (ไฟล์ที่รหัสหนึ่งมีหลายสิบแถวจะได้อ่านง่าย)
export function groupIssues(issues) {
  const groups = new Map()
  for (const x of issues) {
    const code = x.sku || x.ex
    const key = `${code}|${x.issue}`
    const g = groups.get(key)
    if (g) g.rows.push(x.row)
    else groups.set(key, { key, code, name: x.name, issue: x.issue, rows: [x.row] })
  }
  return [...groups.values()]
}

// [10, 11, 12, 15] → '10–12, 15'
export function rowRanges(rows) {
  const parts = []
  for (const row of rows) {
    const last = parts.at(-1)
    if (last && row === last[1] + 1) last[1] = row
    else parts.push([row, row])
  }
  return parts.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ')
}

// แผนนำเข้า: lots = ล็อตใหม่ที่จะบันทึก, existing = เคยนำเข้าแล้ว (ข้าม), issues = ไม่นำเข้า, warnings = นำเข้าแต่ควรตรวจ
export function planCostImport(items, products, currentLots) {
  const match = createMatcher(products)
  const known = new Set(currentLots.map((l) => l.importKey).filter(Boolean))
  const plan = { lots: [], existing: 0, issues: [], warnings: [], products: 0 }
  for (const item of items) {
    const product = match(item)
    const issue = issueOf(item, product)
    if (issue) {
      plan.issues.push({ ...item, issue, product })
      continue
    }
    if (known.has(item.importKey)) {
      plan.existing += 1
      continue
    }
    plan.lots.push({
      productId: product.id,
      product,
      row: item.row,
      lotDate: item.lotDate,
      lotNo: item.lotNo,
      qty: item.qty,
      unitCost: item.unitCost,
      note: '',
      importKey: item.importKey,
    })
    if (item.otherPrice !== null) plan.warnings.push({ ...item, product })
  }
  plan.products = new Set(plan.lots.map((l) => l.productId)).size
  return plan
}
