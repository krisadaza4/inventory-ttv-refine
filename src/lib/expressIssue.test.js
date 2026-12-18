import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  PICK_SKIP,
  PICK_SPLIT,
  RESOLUTION,
  DATE_MODE,
  buildExpressIssue,
  decodeExpressCsv,
  expressNote,
  initialPick,
  manualRow,
  lineKey,
  parseCsv,
  parseInvoiceReport,
  planExpressIssue,
  resolveCode,
  thaiDateToIso,
} from './expressIssue.js'

const readFixture = () => {
  const buffer = readFileSync(new URL('./__fixtures__/express-invoice.csv', import.meta.url))
  return parseInvoiceReport(parseCsv(decodeExpressCsv(buffer)))
}

const products = [
  { id: 'k', sku: 'KB5A02-K', onHand: 10 },
  { id: 'c', sku: 'KB5A02-C', onHand: 10 },
  { id: 'vk', sku: 'VAKB5-K', onHand: 10 },
  { id: 'vc', sku: 'VAKB5-C', onHand: 10 },
  { id: 'kb10', sku: 'KB10A (เตาครบชุด)', onHand: 10 },
  { id: 'kb10lid', sku: 'KB10A-A02 (ฝาทอง)', onHand: 10 },
  { id: 'pan', sku: 'C30-A01', onHand: 100 },
  { id: 'ic30', sku: 'IC30A', onHand: 100 },
  { id: 'kb7a', sku: 'KB7A (เตาครบชุด)', onHand: 300 },
  { id: 'vakb7', sku: 'VAKB7', onHand: 300 },
  { id: 'vakb10', sku: 'VAKB10', onHand: 10 },
  { id: 'vac30', sku: 'VAC30', onHand: 100 },
  { id: 'ikb10', sku: 'IKB10A (ไส้)', onHand: 10 },
  { id: 'vgkb10', sku: 'VGKB10', onHand: 10 },
]
const bundles = [{ sku: 'C30A', items: [{ productId: 'pan', quantity: 1 }, { productId: 'ic30', quantity: 1 }] }]
const context = { products, bundles, mappings: new Map() }

describe('อ่านไฟล์ CSV ใบกำกับของ Express', () => {
  it('อ่านไฟล์จริง (Windows-874) ได้ทุกใบและทุกรายการ', () => {
    const { invoices, error } = readFixture()
    expect(error).toBeNull()
    expect(invoices.map((i) => [i.invoiceNo, i.date, i.customer, i.lines.length])).toEqual([
      ['NV6912061', '2026-12-12', 'ลูกค้า ก', 1],
      ['NV6912062', '2026-12-12', 'ลูกค้า ข', 2],
      ['NV6912063', '2026-12-12', 'ลูกค้า ข', 6],
      ['NV6912064', '2026-12-12', 'ลูกค้า ค', 1],
    ])
    expect(invoices[1].lines).toEqual([
      { code: 'C30A', description: 'เตาC30', quantity: 50, unit: 'ชุด' },
      { code: 'IC30A', description: 'ไส้C30', quantity: 50, unit: 'PCS.' },
    ])
  })

  it('ไฟล์อื่นที่ไม่ใช่รายงานใบกำกับ แจ้งข้อผิดพลาด', () => {
    expect(parseInvoiceReport([['a', 'b']]).error).toBeTruthy()
  })

  it('ใบที่มี * นำหน้า (ยกเลิก) ไม่ถูกเบิก', () => {
    const rows = [
      ['', 'รายงานใบกำกับสินค้า'],
      ['', '*12/12/2569', '', 'NV1', 'ก'],
      ['', '', '', '', '', '', '1', 'IC30A', 'ไส้', '2', 'PCS.'],
    ]
    const { invoices } = parseInvoiceReport(rows)
    expect(invoices[0].cancelled).toBe(true)
    expect(planExpressIssue(invoices, context).rows).toEqual([])
  })

  it('แปลงวันที่ พ.ศ. เป็น ISO', () => {
    expect(thaiDateToIso('12/12/2569')).toBe('2026-12-12')
    expect(thaiDateToIso('31/02/2569')).toBeNull()
  })
})

describe('จับคู่รหัส Express กับสินค้า', () => {
  it('KB5A02 ต้องเลือก -K หรือ -C ทุกครั้ง', () => {
    expect(resolveCode('KB5A02', context)).toEqual({ kind: RESOLUTION.CHOICE, groups: [['k', 'c']], bundles: {}, labels: ['KB5A02'] })
  })
  it('KB3/4/7/8/10 และ C30/C40 ไม่มี VA = เลือกเตาช่องเดียว แม้มีแบบเดียว', () => {
    expect(resolveCode('KB7', context)).toEqual({ kind: RESOLUTION.CHOICE, groups: [['kb7a']], bundles: {}, labels: ['KB7A'] })
    expect(resolveCode('KB10A', context).groups).toEqual([['kb10']])
    // ยังไม่มีสินค้า KB3A ในระบบ: ช่องว่าง เลือกไม่ได้
    expect(resolveCode('KB3', context).groups).toEqual([[]])
    // เตา C30 = ชุด C30A (C30-A01 + IC30A)
    expect(resolveCode('C30A', context)).toEqual({ kind: RESOLUTION.CHOICE, groups: [['@C30A']], bundles: { '@C30A': bundles[0] }, labels: ['C30A'] })
  })
  it('มี VA ต่อท้าย = เตา + วาล์ว / ไส้ + วาล์ว (2 ช่อง)', () => {
    expect(resolveCode('KB7AVA', context).groups).toEqual([['kb7a'], ['vakb7']])
    expect(resolveCode('KB10VA', context).groups).toEqual([['kb10'], ['vakb10']])
    expect(resolveCode('C30AVA', context).groups).toEqual([['@C30A'], ['vac30']])
    expect(resolveCode('IKB10AVA', context).groups).toEqual([['ikb10'], ['vakb10']])
    expect(resolveCode('IC30AVA', context).groups).toEqual([['ic30'], ['vac30']])
    // VG = วาล์วทอง
    expect(resolveCode('IKB10AVG', context).groups).toEqual([['ikb10'], ['vgkb10']])
    expect(resolveCode('KB10AVG', context).groups).toEqual([['kb10'], ['vgkb10']])
    expect(resolveCode('IKB10AVG', context).labels).toEqual(['IKB10A', 'VGKB10'])
    // ไส้ที่ไม่มีวาล์ว จับคู่รหัสตามปกติ
    expect(resolveCode('IC30A', context).kind).toBe(RESOLUTION.EXACT)
  })
  it('รหัสตรง และเดาจากรหัสที่ขึ้นต้นตรงกัน', () => {
    expect(resolveCode('IC30A', context)).toEqual({ kind: RESOLUTION.EXACT, productId: 'ic30' })
    expect(resolveCode('IKB10A', context)).toEqual({ kind: RESOLUTION.GUESS, productId: 'ikb10' })
  })
  it('เดาไม่ได้ต้องเลือกเอง เลือกแล้วจำไว้ใช้ครั้งต่อไป', () => {
    expect(resolveCode('LTP023', context)).toEqual({ kind: RESOLUTION.UNKNOWN, candidates: [] })
    const mappings = new Map([['LTP023', 'kb7a'], ['VAT', null]])
    expect(resolveCode('LTP023', { ...context, mappings })).toEqual({ kind: RESOLUTION.MAPPED, productId: 'kb7a' })
    expect(resolveCode('VAT', { ...context, mappings })).toEqual({ kind: RESOLUTION.MAPPED, productId: PICK_SKIP })
  })
})

describe('วางแผนและตรวจการเบิก', () => {
  const { invoices } = readFixture()

  it('ข้ามรายการที่เคยเบิกแล้ว (เลขใบกำกับ + รหัส)', () => {
    const plan = planExpressIssue(invoices, context, new Set([lineKey('NV6912061', 'KB7')]))
    expect(plan.skipped.map((s) => s.code)).toEqual(['KB7'])
    expect(plan.rows).toHaveLength(9)
  })

  it('แบ่ง KB5A02 เป็น -K และ -C ได้ รวมต้องเท่าจำนวนในใบ', () => {
    const plan = planExpressIssue(invoices.filter((i) => i.invoiceNo === 'NV6912063'), context)
    const row = plan.rows.find((r) => r.code === 'KB5A02')
    const only = [row]
    const wrong = buildExpressIssue(only, { [row.key]: { choices: [{ productId: PICK_SPLIT, split: { k: '3', c: '1' } }] } }, products, 'staff', '2026-12-16')
    expect(wrong.errors[row.key]).toMatch('ต้องเท่ากับ 5')
    const ok = buildExpressIssue(only, { [row.key]: { choices: [{ productId: PICK_SPLIT, split: { k: '3', c: '2' } }] } }, products, 'staff', '2026-12-16')
    expect(ok.errors).toEqual({})
    expect(ok.items.map((i) => [i.productId, i.quantity, i.movementDate])).toEqual([
      ['k', 3, '2026-12-12'],
      ['c', 2, '2026-12-12'],
    ])
    expect(ok.mappings).toEqual([])
    const none = buildExpressIssue(only, {}, products, 'staff', '2026-12-16')
    expect(none.errors[row.key]).toBe('กรุณาเลือกแบบสินค้า')
  })

  it('KB5A02VA เลือกเตา -K/-C และวาล์ว -K/-C แยกกันได้ แต่ละช่องแบ่งจำนวนได้', () => {
    const resolution = resolveCode('KB5A02VA', context)
    expect(resolution.groups).toEqual([
      ['k', 'c'],
      ['vk', 'vc'],
    ])
    const row = { key: 'IV1|KB5A02VA', invoiceNo: 'IV1', date: '2026-12-16', customer: '', code: 'KB5A02VA', quantity: 4, resolution }
    expect(initialPick(row).choices).toHaveLength(2)
    const mixed = buildExpressIssue([row], { [row.key]: { choices: [{ productId: 'c', split: {} }, { productId: 'vk', split: {} }] } }, products, 'staff', '2026-12-16')
    expect(mixed.errors).toEqual({})
    expect(mixed.items.map((i) => [i.productId, i.quantity])).toEqual([
      ['c', 4],
      ['vk', 4],
    ])
    expect(mixed.mappings).toEqual([])
    const half = buildExpressIssue([row], { [row.key]: { choices: [{ productId: 'c', split: {} }] } }, products, 'staff', '2026-12-16')
    expect(half.errors[row.key]).toBe('กรุณาเลือกแบบสินค้า')
    const split = buildExpressIssue(
      [row],
      { [row.key]: { choices: [{ productId: 'k', split: {} }, { productId: PICK_SPLIT, split: { vk: '1', vc: '3' } }] } },
      products,
      'staff',
      '2026-12-16',
    )
    expect(split.errors).toEqual({})
    expect(split.items.map((i) => [i.productId, i.quantity])).toEqual([
      ['k', 4],
      ['vk', 1],
      ['vc', 3],
    ])
    const badSplit = buildExpressIssue(
      [row],
      { [row.key]: { choices: [{ productId: 'k', split: {} }, { productId: PICK_SPLIT, split: { vk: '1', vc: '1' } }] } },
      products,
      'staff',
      '2026-12-16',
    )
    expect(badSplit.errors[row.key]).toMatch('ต้องเท่ากับ 4')
    const tooMany = buildExpressIssue([{ ...row, quantity: 11 }], { [row.key]: { choices: [{ productId: 'k', split: {} }, { productId: 'vk', split: {} }] } }, products, 'staff', '2026-12-16')
    expect(tooMany.errors[row.key]).toMatch('คงเหลือไม่พอ')
  })

  it('C30AVA เลือกเตาเป็นชุด (ตัดกะทะ + ไส้) และวาล์ว รวมกับ IC30A แถวอื่นแล้วตรวจคงเหลือ', () => {
    const plan = planExpressIssue(invoices.filter((i) => i.invoiceNo === 'NV6912062'), context)
    const [c30aPlain, ic30a] = plan.rows
    const c30a = { ...c30aPlain, code: 'C30AVA', resolution: resolveCode('C30AVA', context) }
    const picks = {
      [c30a.key]: { choices: [{ productId: '@C30A', split: {} }, { productId: 'vac30', split: {} }] },
      [ic30a.key]: initialPick(ic30a),
    }
    const result = buildExpressIssue([c30a, ic30a], picks, products, 'staff', '2026-12-16')
    expect(result.errors).toEqual({})
    expect(result.items.map((i) => [i.productId, i.quantity])).toEqual([
      ['pan', 50],
      ['ic30', 50],
      ['vac30', 50],
      ['ic30', 50],
    ])
    expect(buildExpressIssue([c30a], {}, products, 'staff', '2026-12-16').errors[c30a.key]).toBe('กรุณาเลือกแบบสินค้า')
    const split = buildExpressIssue(
      [c30a],
      { [c30a.key]: { choices: [{ productId: PICK_SPLIT, split: { '@C30A': '50' } }, { productId: 'vac30', split: {} }] } },
      products,
      'staff',
      '2026-12-16',
    )
    expect(split.items.map((i) => [i.productId, i.quantity])).toEqual([
      ['pan', 50],
      ['ic30', 50],
      ['vac30', 50],
    ])
    const low = products.map((p) => (p.id === 'ic30' ? { ...p, onHand: 99 } : p))
    expect(Object.keys(buildExpressIssue([c30a, ic30a], picks, low, 'staff', '2026-12-16').errors)).toHaveLength(2)
    // C30A ไม่มี VA ตัดแค่ชุดเตา
    const stoveOnly = buildExpressIssue([c30aPlain], { [c30aPlain.key]: { choices: [{ productId: '@C30A', split: {} }] } }, products, 'staff', '2026-12-16')
    expect(stoveOnly.items.map((i) => [i.productId, i.quantity])).toEqual([
      ['pan', 50],
      ['ic30', 50],
    ])
  })

  it('จำรหัสที่ผู้ใช้เลือกหรือยืนยันจากการเดา รวมทั้งรายการที่ไม่ใช่สินค้า', () => {
    const plan = planExpressIssue(invoices.filter((i) => i.invoiceNo === 'NV6912063'), context)
    const rows = plan.rows.filter((r) => ['IKB10A', 'LTP023'].includes(r.code))
    const [ikb10, ltp] = rows
    expect(ikb10.resolution.kind).toBe(RESOLUTION.GUESS)
    const result = buildExpressIssue(rows, { [ltp.key]: { productId: 'kb7a', split: {} } }, products, 'staff', '2026-12-16')
    expect(result.errors).toEqual({})
    expect(result.mappings).toEqual([
      { express_code: 'IKB10A', product_id: 'ikb10' },
      { express_code: 'LTP023', product_id: 'kb7a' },
    ])
    const skip = buildExpressIssue([ltp], { [ltp.key]: { productId: PICK_SKIP, split: {} } }, products, 'staff', '2026-12-16')
    expect(skip.items).toEqual([])
    expect(skip.mappings).toEqual([{ express_code: 'LTP023', product_id: null }])
  })

  it('บัญชีดูอย่างเดียวเบิกไม่ได้ และวันที่ในอนาคตไม่ผ่าน', () => {
    const plan = planExpressIssue(invoices, context)
    const viewer = buildExpressIssue(plan.rows, {}, products, 'sales', '2026-12-16')
    expect(viewer.items).toEqual([])
    expect(Object.keys(viewer.errors)).toHaveLength(plan.rows.length)
    const past = buildExpressIssue(plan.rows.slice(0, 1), { [plan.rows[0].key]: { choices: [{ productId: 'kb7a', split: {} }] } }, products, 'staff', '2026-12-01')
    expect(past.errors[plan.rows[0].key]).toMatch('อนาคต')
  })

  it('เลือกเบิกวันนี้: ใบกำกับลงวันล่วงหน้าเบิกได้ และใช้วันนี้เป็นวันที่เบิก', () => {
    const plan = planExpressIssue(invoices, context)
    const row = plan.rows[0]
    const picks = { [row.key]: { choices: [{ productId: 'kb7a', split: {} }] } }
    const result = buildExpressIssue([row], picks, products, 'staff', '2026-12-01', DATE_MODE.TODAY)
    expect(result.errors).toEqual({})
    expect(result.items.map((i) => i.movementDate)).toEqual(['2026-12-01'])
    expect(result.lines.map((l) => l.movement_date)).toEqual(['2026-12-01'])
    const byInvoice = buildExpressIssue([row], picks, products, 'staff', '2026-12-20', DATE_MODE.INVOICE)
    expect(byInvoice.items.map((i) => i.movementDate)).toEqual([row.date])
  })

  it('เพิ่มรายการเบิกเอง (สินค้าที่ไม่อยู่ใน CSV): ผูกกับใบกำกับ ไม่บันทึกรหัส Express', () => {
    const plan = planExpressIssue(invoices.filter((i) => i.invoiceNo === 'NV6912061'), context)
    const [kb7] = plan.rows
    const extra = manualRow(kb7, 0)
    const rows = [kb7, extra]
    const kb7Pick = { choices: [{ productId: 'kb7a', split: {} }] }
    const noQty = buildExpressIssue(rows, { [kb7.key]: kb7Pick, [extra.key]: { productId: 'vakb7', quantity: '' } }, products, 'staff', '2026-12-16')
    expect(noQty.errors[extra.key]).toBe('จำนวนต้องเป็นตัวเลขมากกว่า 0')
    const noProduct = buildExpressIssue(rows, { [kb7.key]: kb7Pick, [extra.key]: { productId: '', quantity: '3' } }, products, 'staff', '2026-12-16')
    expect(noProduct.errors[extra.key]).toBe('กรุณาเลือกสินค้าในระบบ')
    const ok = buildExpressIssue(rows, { [kb7.key]: kb7Pick, [extra.key]: { productId: 'vakb7', quantity: '3' } }, products, 'staff', '2026-12-16')
    expect(ok.errors).toEqual({})
    expect(ok.items.map((i) => [i.productId, i.quantity, i.note])).toEqual([
      ['kb7a', 200, 'ขายส่ง NV6912061 ลูกค้า ก'],
      ['vakb7', 3, 'ขายส่ง NV6912061 ลูกค้า ก (เพิ่มเอง)'],
    ])
    expect(ok.lines).toHaveLength(1)
    expect(ok.mappings).toEqual([])
    const alone = buildExpressIssue([extra], { [extra.key]: { productId: 'vakb7', quantity: '3' } }, products, 'staff', '2026-12-16')
    expect(alone.errors[extra.key]).toMatch('ต้องมีรายการจาก CSV')
  })

  it('หมายเหตุไม่เกิน 200 ตัวอักษร', () => {
    expect(expressNote({ invoiceNo: 'NV1', customer: 'ก'.repeat(300) }).length).toBe(200)
  })
})
