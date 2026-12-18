import { canRecordMovements } from './roles.js'
import { ISSUE_NOTE_MAX } from './bulkIssue.js'
import { parseAmount } from './stockRules.js'

// เบิกออกจาก CSV "รายงานใบกำกับสินค้า เรียงตามวันที่" ของโปรแกรมบัญชี Express (ฝ่ายขายส่ง ผู้ใช้กำหนด 2026-12-16)
// - วันที่เบิก = วันที่ในใบกำกับ, หมายเหตุ "ขายส่ง <เลขใบกำกับ> <ลูกค้า>"
// - กันเบิกซ้ำด้วยเลขใบกำกับ + รหัส Express (express_issued_lines)
// - รหัส Express ที่ไม่ตรงกับรหัสในระบบ: ระบบเดาจากรหัสที่ขึ้นต้นตรงกัน ถ้าเดาไม่ได้ให้ผู้เบิกเลือก แล้วจำไว้ (express_sku_map)
// - รหัสที่ต้องเลือกทุกครั้ง (EXPRESS_CHOICES) เช่น KB5A02 = เตา 2 เจ้า แบ่งจำนวนได้
// - รหัสที่เป็นชุด (เช่น C30A = C30-A01 + IC30A) ใช้ตารางชุดสินค้า (Bundle) เดียวกับเบิกจาก PDF
export const EXPRESS_NOTE = 'ขายส่ง'

// รหัส Express ที่มีสินค้าในระบบหลายแบบ ผู้เบิกต้องเลือกทุกครั้ง (แบ่งจำนวนได้)
// แต่ละรหัส = รายการชิ้นส่วนที่ตัด 1 ชิ้นต่อ 1 ชุด แต่ละชิ้นเลือกแบบได้อิสระ
// เช่น KB5A02VA (เตา + วาล์วอลูมิเนียม) เลือกเตา -K/-C และวาล์ว -K/-C แยกกัน
// ตัวเลือกที่ขึ้นต้นด้วย @ คือชุดสินค้า (Bundle) เช่น @C30A = C30-A01 + IC30A
// ช่องที่มีตัวเลือกเดียวก็ทำเป็นช่องเลือกไว้ เผื่ออนาคตมีแบบเพิ่ม (เพิ่มรหัสในรายการได้เลย)
export const BUNDLE_OPTION = '@'
// รุ่นเตา: เตา (stove) ไส้เตา (insert) วาล์ว (valve)
const STOVE_MODELS = {
  KB3: { stove: ['KB3A'], insert: ['IKB3A'], valve: ['VAKB3'] },
  KB4: { stove: ['KB4'], insert: ['IKB4A'], valve: ['VAKB4'] },
  KB7: { stove: ['KB7A'], insert: ['IKB7A'], valve: ['VAKB7'] },
  KB8: { stove: ['KB8A'], insert: ['IKB8A'], valve: ['VAKB8'] },
  KB10: { stove: ['KB10A'], insert: ['IKB10A'], valve: ['VAKB10'], goldValve: ['VGKB10'] },
  C30: { stove: ['@C30A'], insert: ['IC30A'], valve: ['VAC30'] },
  C40: { stove: ['@C40A'], insert: ['IC40A'], valve: ['VAC40'] },
}
// รหัสใน Express (ทั้งรหัสรุ่น KB7 และรุ่น A KB7A):
// KB7A = เตาอย่างเดียว (1 ช่อง) · KB7AVA = เตา + วาล์ว (2 ช่อง) · IKB7AVA = ไส้ + วาล์ว (2 ช่อง)
// VG ต่อท้าย = วาล์วทอง (เฉพาะรุ่นที่มี goldValve) เช่น KB10AVG, IKB10AVG
// ไส้ที่ไม่มีวาล์ว (IKB7A) ไม่อยู่ในรายการนี้ ใช้การจับคู่รหัสตามปกติ
const stoveChoices = () =>
  Object.fromEntries(
    Object.entries(STOVE_MODELS).flatMap(([model, { stove, insert, valve, goldValve }]) =>
      ['', 'A'].flatMap((suffix) => [
        [`${model}${suffix}`, [stove]],
        [`${model}${suffix}VA`, [stove, valve]],
        [`I${model}${suffix}VA`, [insert, valve]],
        ...(goldValve
          ? [
              [`${model}${suffix}VG`, [stove, goldValve]],
              [`I${model}${suffix}VG`, [insert, goldValve]],
            ]
          : []),
      ]),
    ),
  )
export const EXPRESS_CHOICES = {
  KB5A02: [['KB5A02-K', 'KB5A02-C']],
  KB5A02VA: [
    ['KB5A02-K', 'KB5A02-C'],
    ['VAKB5-K', 'VAKB5-C'],
  ],
  ...stoveChoices(),
}

// วันที่เบิก: วันนี้ (วันจัดของออกจากคลัง) หรือวันที่ในใบกำกับ
export const DATE_MODE = { TODAY: 'today', INVOICE: 'invoice' }

export const PICK_SKIP = 'skip' // ไม่ใช่สินค้าในสต็อก ไม่ต้องเบิก
export const PICK_SPLIT = 'split' // แบ่งจำนวนหลายแบบ (เฉพาะรหัสใน EXPRESS_CHOICES)

export const RESOLUTION = {
  EXACT: 'exact', // รหัสตรงกับสินค้าในระบบ
  BUNDLE: 'bundle', // รหัสเป็นชุดสินค้า แตกเป็นชิ้นส่วน
  CHOICE: 'choice', // ต้องเลือกทุกครั้ง
  MAPPED: 'mapped', // เคยเลือกไว้แล้ว (แก้ได้)
  GUESS: 'guess', // ระบบเดาจากรหัสที่ขึ้นต้นตรงกัน (แก้ได้)
  UNKNOWN: 'unknown', // ต้องเลือกเอง
}

export const PARSE_ERROR = {
  NOT_REPORT: 'ไม่ใช่ไฟล์ "รายงานใบกำกับสินค้า" ที่ส่งออกจาก Express',
  EMPTY: 'ไม่พบใบกำกับในไฟล์',
}

export const normalizeCode = (code) => String(code ?? '').trim().toUpperCase()
export const lineKey = (invoiceNo, code) => `${String(invoiceNo).trim()}|${normalizeCode(code)}`

// ไฟล์ CSV ของ Express เป็นภาษาไทยแบบ Windows-874 (TIS-620)
export function decodeExpressCsv(buffer) {
  const bytes = new Uint8Array(buffer)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-874').decode(bytes)
  }
}

// แยก CSV เป็นแถว รองรับค่าที่อยู่ในเครื่องหมายคำพูดและ "" แทน "
export function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') {
        quoted = false
      } else {
        cell += ch
      }
    } else if (ch === '"' && cell === '') {
      quoted = true
    } else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

// "12/12/2569" (พ.ศ.) → "2026-12-12" รูปแบบไม่ถูกต้องคืน null
export function thaiDateToIso(text) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(text ?? '').trim())
  if (!match) return null
  const [, d, m, y] = match.map(Number)
  const year = y > 2400 ? y - 543 : y
  const date = new Date(Date.UTC(year, m - 1, d))
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

const DATE_CELL = /^\*?\s*\d{1,2}\/\d{1,2}\/\d{4}$/

// แถวของรายงาน (ตามไฟล์จริง invoice-report/142.CSV)
//   หัวใบกำกับ: [ '', วันที่, '', เลขที่, ลูกค้า, พนักงานขาย, … ]  ใบที่ถูกยกเลิกมี '*' นำหน้า
//   รายการ   : [ '', '', '', '', '', '', ลำดับ, รหัส, รายละเอียด, จำนวน, หน่วย, ราคา, … ]
// คืน { invoices: [{ invoiceNo, date, customer, cancelled, lines: [{ code, description, quantity, unit }] }], error }
export function parseInvoiceReport(rows) {
  const isReport = rows.some((r) => r.some((c) => String(c).includes('ใบกำกับสินค้า')))
  if (!isReport) return { invoices: [], error: PARSE_ERROR.NOT_REPORT }
  const invoices = []
  let current = null
  for (const r of rows) {
    const cells = r.map((c) => String(c ?? '').trim())
    if (DATE_CELL.test(cells[1] ?? '') && cells[3]) {
      const marked = [cells[1], cells[2], cells[3]].some((c) => c.startsWith('*'))
      const invoiceNo = cells[3].replace(/^[*>]\s*/, '')
      current = {
        invoiceNo,
        date: thaiDateToIso(cells[1].replace(/^\*\s*/, '')),
        customer: cells[4] ?? '',
        cancelled: marked,
        lines: [],
      }
      invoices.push(current)
      continue
    }
    if (current && /^\d+$/.test(cells[6] ?? '') && cells[7]) {
      const quantity = Number(String(cells[9] ?? '').replace(/,/g, ''))
      current.lines.push({
        code: normalizeCode(cells[7]),
        description: cells[8] ?? '',
        quantity: Number.isFinite(quantity) ? quantity : 0,
        unit: cells[10] ?? '',
      })
    }
  }
  if (invoices.length === 0) return { invoices, error: PARSE_ERROR.EMPTY }
  return { invoices, error: null }
}

// รหัสหลักของ SKU ในระบบ เช่น "KB10A (เตาครบชุด)" → "KB10A"
const baseSku = (sku) => normalizeCode(sku).split(/[\s(]/)[0]

// หาว่ารหัส Express ตรงกับสินค้าไหน (products = สินค้าที่เปิดใช้งาน, mappings = Map(code → productId | null))
export function resolveCode(code, { products, bundles = [], mappings = new Map() }) {
  const key = normalizeCode(code)
  const choice = EXPRESS_CHOICES[key]
  if (choice) {
    // groups = ชิ้นส่วนละ 1 กลุ่ม แต่ละกลุ่มคือ id สินค้าที่เลือกได้ หรือ "@รหัสชุด" (ชิ้นส่วนอยู่ใน bundles)
    const bundleOptions = {}
    const groups = choice.map((skus) =>
      skus
        .map((sku) => {
          if (sku.startsWith(BUNDLE_OPTION)) {
            const bundle = bundles.find((b) => normalizeCode(b.sku) === sku.slice(1))
            const usable = bundle && bundle.items.length > 0 && bundle.items.every((item) => products.some((p) => p.id === item.productId))
            if (!usable) return null
            bundleOptions[sku] = { sku: bundle.sku, items: bundle.items }
            return sku
          }
          // รหัสตรงตัว หรือรหัสหลักตรงกัน (เช่น "KB10A (เตาครบชุด)")
          const product = products.find((p) => normalizeCode(p.sku) === sku) ?? products.find((p) => baseSku(p.sku) === sku)
          return product?.id ?? null
        })
        .filter(Boolean),
    )
    // ชื่อแต่ละช่อง (แสดงในช่องเลือก แม้ยังไม่มีสินค้าในระบบ) เช่น KB10A, VGKB10
    const labels = choice.map((skus) => skus[0].replace(BUNDLE_OPTION, '').split('-')[0])
    return { kind: RESOLUTION.CHOICE, groups, bundles: bundleOptions, labels }
  }
  const exact = products.find((p) => normalizeCode(p.sku) === key) ?? products.find((p) => p.legacySku && normalizeCode(p.legacySku) === key)
  if (exact && !(exact.onHand <= 0 && bundles.some((b) => normalizeCode(b.sku) === key))) {
    return { kind: RESOLUTION.EXACT, productId: exact.id }
  }
  const bundle = bundles.find((b) => normalizeCode(b.sku) === key)
  if (bundle) return { kind: RESOLUTION.BUNDLE, bundle: bundle.sku, items: bundle.items }
  if (mappings.has(key)) {
    const productId = mappings.get(key)
    if (productId === null) return { kind: RESOLUTION.MAPPED, productId: PICK_SKIP }
    if (products.some((p) => p.id === productId)) return { kind: RESOLUTION.MAPPED, productId }
  }
  const candidates = products.filter((p) => baseSku(p.sku) === key)
  if (candidates.length === 1) return { kind: RESOLUTION.GUESS, productId: candidates[0].id }
  return { kind: RESOLUTION.UNKNOWN, candidates: candidates.map((p) => p.id) }
}

// แผนการเบิกจากใบกำกับทั้งไฟล์
// issuedKeys = Set ของ lineKey ที่เคยเบิกแล้ว
// คืน rows (รายการที่ต้องเบิก รวมรหัสซ้ำในใบเดียวกัน), skipped (เคยเบิกแล้ว), cancelled (ใบที่ถูกยกเลิก)
export function planExpressIssue(invoices, context, issuedKeys = new Set()) {
  const rows = []
  const skipped = []
  const cancelled = []
  const byKey = new Map()
  for (const invoice of invoices) {
    if (invoice.cancelled) {
      cancelled.push(invoice)
      continue
    }
    for (const line of invoice.lines) {
      const key = lineKey(invoice.invoiceNo, line.code)
      if (issuedKeys.has(key)) {
        skipped.push({ ...line, invoiceNo: invoice.invoiceNo, customer: invoice.customer })
        continue
      }
      const existing = byKey.get(key)
      if (existing) {
        existing.quantity += line.quantity
        continue
      }
      const row = {
        key,
        invoiceNo: invoice.invoiceNo,
        date: invoice.date,
        customer: invoice.customer,
        ...line,
        resolution: resolveCode(line.code, context),
      }
      byKey.set(key, row)
      rows.push(row)
    }
  }
  return { rows, skipped, cancelled }
}

// ค่าเริ่มต้นของตัวเลือกแต่ละแถว: { productId, split: { [productId]: ข้อความจำนวน } }
// รหัสที่ต้องเลือกทุกครั้ง: { choices: [{ productId, split }] } ชิ้นส่วนละ 1 ตัวเลือก
export function initialPick(row) {
  if (row.manual) return { productId: '', split: {}, quantity: '' }
  const r = row.resolution
  if (r.kind === RESOLUTION.CHOICE) return { productId: '', split: {}, choices: r.groups.map(() => ({ productId: '', split: {} })) }
  if (r.kind === RESOLUTION.EXACT || r.kind === RESOLUTION.MAPPED || r.kind === RESOLUTION.GUESS) return { productId: r.productId, split: {} }
  return { productId: '', split: {} }
}

// รายการที่ผู้เบิกเพิ่มเอง (สินค้าที่ไม่อยู่ใน CSV) ผูกกับใบกำกับในไฟล์ ไม่บันทึกเป็นรหัส Express (ไม่จำ ไม่กันซ้ำ)
export const MANUAL_NOTE = 'เพิ่มเอง'
export function manualRow(invoice, index) {
  return {
    key: `manual|${index}`,
    manual: true,
    invoiceNo: invoice.invoiceNo,
    date: invoice.date,
    customer: invoice.customer,
    code: '',
    description: MANUAL_NOTE,
    quantity: 0,
    unit: '',
    resolution: { kind: RESOLUTION.UNKNOWN, candidates: [] },
  }
}

export function expressNote(row, bundle = null) {
  const parts = [EXPRESS_NOTE, row.invoiceNo, row.customer].filter(Boolean).join(' ')
  const note = row.manual ? `${parts} (${MANUAL_NOTE})` : bundle ? `${parts} (ชุด ${bundle})` : parts
  return note.length <= ISSUE_NOTE_MAX ? note : `${note.slice(0, ISSUE_NOTE_MAX - 1)}…`
}

// ชิ้นส่วนที่ตัดจากรหัสที่ต้องเลือกทุกครั้ง (เพิ่มลง parts) คืนข้อความผิดพลาด หรือ null
function choiceParts(resolution, choices, quantity, parts) {
  const { groups, bundles = {} } = resolution
  // ตัวเลือกที่เป็นชุด แตกเป็นชิ้นส่วน
  const push = (id, amount) => {
    if (bundles[id]) for (const item of bundles[id].items) parts.push({ productId: item.productId, quantity: amount * item.quantity })
    else parts.push({ productId: id, quantity: amount })
  }
  for (let i = 0; i < groups.length; i += 1) {
    const options = groups[i]
    const choice = choices[i] ?? { productId: '', split: {} }
    if (choice.productId === PICK_SPLIT) {
      let sum = 0
      for (const id of options) {
        const text = String(choice.split?.[id] ?? '').trim()
        if (text === '' || text === '0') continue
        const amount = parseAmount(text)
        if (amount === null || amount <= 0) return 'จำนวนต้องเป็นตัวเลขมากกว่า 0'
        sum += amount
        push(id, amount)
      }
      if (Math.round(sum * 100) !== Math.round(quantity * 100)) return `จำนวนที่แบ่งรวมกันต้องเท่ากับ ${quantity} (ตอนนี้ ${sum})`
    } else if (options.includes(choice.productId)) {
      push(choice.productId, quantity)
    } else {
      return 'กรุณาเลือกแบบสินค้า'
    }
  }
  return null
}

// รวมเป็นรายการที่จะส่ง และตรวจทุกแถว
// picks = { [row.key]: { productId, split } } (ค่าจาก initialPick ที่ผู้ใช้แก้แล้ว)
// dateMode = DATE_MODE.TODAY เบิกเป็นวันนี้ (ใบกำกับลงวันล่วงหน้าได้) / DATE_MODE.INVOICE เบิกตามวันที่ในใบกำกับ
// คืน { items, lines, mappings, errors: { [row.key]: ข้อความ } }
export function buildExpressIssue(rows, picks, products, role, today, dateMode = DATE_MODE.INVOICE) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const items = []
  const lines = []
  const mappings = []
  const errors = {}
  const totals = new Map()

  if (!canRecordMovements(role)) {
    for (const row of rows) errors[row.key] = 'บัญชีนี้ดูข้อมูลได้อย่างเดียว บันทึกรายการไม่ได้'
    return { items, lines, mappings, errors }
  }

  for (const row of rows) {
    const pick = picks[row.key] ?? initialPick(row)
    const r = row.resolution
    const fail = (message) => {
      errors[row.key] = message
    }
    if (!row.date) {
      fail('วันที่ในใบกำกับไม่ถูกต้อง')
      continue
    }
    if (dateMode !== DATE_MODE.TODAY && row.date > today) {
      fail('วันที่ในใบกำกับเป็นวันในอนาคต (เลือก "เบิกวันนี้" ถ้าจัดของออกวันนี้)')
      continue
    }
    const movementDate = dateMode === DATE_MODE.TODAY ? today : row.date
    const quantity = row.manual ? parseAmount(String(pick.quantity ?? '').trim()) : row.quantity
    if (row.manual && !(quantity > 0)) {
      fail('จำนวนต้องเป็นตัวเลขมากกว่า 0')
      continue
    }
    if (!(quantity > 0)) {
      fail('จำนวนในใบกำกับไม่ถูกต้อง')
      continue
    }

    let parts = []
    let bundle = null
    if (r.kind === RESOLUTION.BUNDLE) {
      bundle = r.bundle
      if (r.items.length === 0 || r.items.some((item) => !byId.has(item.productId))) {
        fail('ชุดสินค้านี้มีชิ้นส่วนที่ปิดใช้งาน')
        continue
      }
      parts = r.items.map((item) => ({ productId: item.productId, quantity: quantity * item.quantity }))
    } else if (pick.productId === PICK_SKIP && r.kind !== RESOLUTION.CHOICE && !row.manual) {
      parts = []
    } else if (r.kind === RESOLUTION.CHOICE) {
      const message = choiceParts(r, pick.choices ?? [], quantity, parts)
      if (message) {
        fail(message)
        continue
      }
    } else if (pick.productId && byId.has(pick.productId)) {
      parts = [{ productId: pick.productId, quantity }]
    } else {
      fail(r.kind === RESOLUTION.CHOICE ? 'กรุณาเลือกแบบสินค้า' : 'กรุณาเลือกสินค้าในระบบ')
      continue
    }

    for (const part of parts) {
      items.push({ productId: part.productId, quantity: part.quantity, note: expressNote(row, bundle), movementDate, rowKey: row.key })
      totals.set(part.productId, (totals.get(part.productId) ?? 0) + part.quantity)
    }
    if (row.manual) continue
    lines.push({ invoice_no: row.invoiceNo, express_code: row.code, movement_date: movementDate, customer: row.customer })
    if (r.kind === RESOLUTION.GUESS || r.kind === RESOLUTION.UNKNOWN || (r.kind === RESOLUTION.MAPPED && pick.productId !== r.productId)) {
      mappings.push({ express_code: row.code, product_id: pick.productId === PICK_SKIP ? null : pick.productId })
    }
  }

  // คงเหลือพอไหม (รวมทุกแถวที่ใช้สินค้าเดียวกัน)
  for (const [productId, total] of totals) {
    const product = byId.get(productId)
    if (total > product.onHand) {
      for (const item of items) {
        if (item.productId === productId && !errors[item.rowKey]) {
          errors[item.rowKey] = `${product.sku} คงเหลือไม่พอ (คงเหลือ ${product.onHand} ต้องเบิกรวม ${total})`
        }
      }
    }
  }

  // รายการเพิ่มเองต้องมาพร้อมรายการจาก CSV อย่างน้อย 1 รายการ (ระบบบันทึกใบกำกับเพื่อกันเบิกซ้ำ)
  if (lines.length === 0 && items.length > 0 && Object.keys(errors).length === 0) {
    for (const row of rows) if (row.manual) errors[row.key] = 'ต้องมีรายการจาก CSV อย่างน้อย 1 รายการ (ถ้าเบิกแค่รายการเพิ่มเอง ใช้ "เบิกออกหลายรายการ")'
  }

  const uniqueMappings = [...new Map(mappings.map((m) => [m.express_code, m])).values()]
  return { items, lines, mappings: uniqueMappings, errors }
}
