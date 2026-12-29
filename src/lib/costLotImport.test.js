import { describe, expect, it } from 'vitest'
import { ISSUE, createMatcher, fileDate, groupIssues, looseCode, parseCostFile, planCostImport, rowRanges } from './costLotImport.js'

// ข้อมูลสมมติ (ไม่ใช่ราคาจริง)
const HEAD = ['รหัสผู้จำหน่าย', 'ชื่อผู้จำหน่าย', 'วันที่', 'เลขที่', 'เลขที่บิล', 'รหัสสินค้า EX.', 'รหัสสินค้า IN.', 'รายละเอียด', 'จำนวน', 'ราคาต่อหน่วยก่อนVat', 'รับเข้า', null, 'คงเหลือ', null, null, null]
const SUB = [null, null, null, null, null, null, null, null, null, 'EXP.', 'Lot No.', 'ว.ด.ป.', 'Lot No.', 'ว.ด.ป.', 'จำนวน', 'ราคาต่อหน่วย']
const day = (y, m, d) => new Date(Date.UTC(y, m - 1, d))
const line = ({ supplier = 'IM1', ex, sku = null, date = day(1969, 12, 6), doc = 'IM1', qty = 10, landed = 5, lotNo = 'L1', lotDate = null, lotPrice = landed }) => [
  supplier, 'ผู้จำหน่ายสมมติ', date, doc, 'B1', ex, sku, 'สินค้า', qty, landed, null, null, lotNo, lotDate, null, lotPrice,
]
const file = (...lines) => [['รายงาน'], HEAD, SUB, ...lines.map(line)]
const product = (sku) => ({ id: sku, sku })

describe('fileDate', () => {
  it('พ.ศ. 2 หลัก (19xx), พ.ศ. 4 หลัก และ ค.ศ.', () => {
    expect(fileDate(day(1969, 12, 6))).toBe('2026-12-06')
    expect(fileDate(day(2568, 5, 20))).toBe('2025-05-20')
    expect(fileDate(day(2026, 1, 2))).toBe('2026-01-02')
    expect(fileDate('x')).toBeNull()
  })
})

describe('parseCostFile', () => {
  it('ไม่มีหัวตาราง / หัวตารางไม่ครบ', () => {
    expect(parseCostFile([['a']]).error).toMatch('ไม่พบหัวตาราง')
    expect(parseCostFile([HEAD, []]).error).toMatch('EXP.')
  })

  it('ใช้ราคา EXP. ไม่มีจึงใช้ราคาล็อต และยึดวันที่ของล็อต', () => {
    const { items } = parseCostFile(
      file({ ex: 'A1', landed: 0.26, lotPrice: 26, lotDate: day(1964, 12, 31) }, { ex: 'A2', landed: null, lotPrice: 7 }, { ex: 'A3', landed: null, lotPrice: null }),
    )
    expect(items[0]).toMatchObject({ row: 4, unitCost: 0.26, otherPrice: 26, lotDate: '2021-12-31' })
    expect(items[1]).toMatchObject({ unitCost: 7, otherPrice: null, lotDate: '2026-12-06' })
    expect(items[2].unitCost).toBeNull()
  })

  it('กุญแจไม่ซ้ำกันในไฟล์ และไม่เปลี่ยนเมื่อแก้ราคา ไม่เก็บชื่อผู้จำหน่าย', () => {
    const a = parseCostFile(file({ ex: 'A1' }, { ex: 'A1' })).items
    const b = parseCostFile(file({ ex: 'A1', landed: 9, qty: 1 })).items
    expect(a[0].importKey).not.toBe(a[1].importKey)
    expect(b[0].importKey).toBe(a[0].importKey)
    expect(JSON.stringify(a)).not.toMatch('ผู้จำหน่าย')
  })
})

describe('createMatcher', () => {
  const match = createMatcher(['AP-001B', 'AP001-A01', 'GL-703B', 'GL-703T', 'WX-104', 'VAKB5-C', 'VAKB5-K', 'Z-1', 'Z1'].map(product))
  const sku = (ex, inn = '') => match({ ex, sku: inn })?.sku ?? null

  it('เทียบโดยไม่สนเครื่องหมาย -', () => {
    expect(looseCode(' ap-001 b')).toBe('AP001B')
    expect(sku('AP001B')).toBe('AP-001B')
    expect(sku('X', 'AP-001-A01')).toBe('AP001-A01')
  })

  it('รหัสที่ฝ่ายบัญชียืนยัน', () => {
    expect(sku('GL703B', 'GL-703T')).toBe('GL-703B')
    expect(sku('GL703T', 'GL-703T')).toBe('GL-703T')
    expect(sku('WX104Y', 'WX-104Y')).toBe('WX-104')
    expect(sku('VAKB5')).toBe('VAKB5-C')
  })

  it('ตรงหลายตัวหรือไม่มี = ไม่เดา (รหัสตรงตัวยังใช้ได้)', () => {
    expect(sku('Z 1')).toBeNull()
    expect(sku('', 'Z-1')).toBe('Z-1')
    expect(sku('AP004', 'AP-004')).toBeNull()
  })
})

describe('ไฟล์ K (ผู้จำหน่าย PU0092)', () => {
  it('VAKB5 แยก C/K ตามผู้จำหน่าย', () => {
    const { items } = parseCostFile(file({ ex: 'VAKB5\u00a0', supplier: 'IM0014\u00a0' }, { ex: 'VAKB5\u00a0', supplier: 'PU0092\u00a0', doc: 'IM2' }))
    const plan = planCostImport(items, [product('VAKB5-C'), product('VAKB5-K')], [])
    expect(plan.lots.map((l) => l.productId)).toEqual(['VAKB5-C', 'VAKB5-K'])
  })

  it('ราคา 0 ไม่นำเข้า', () => {
    const { items } = parseCostFile(file({ ex: 'A1', landed: null, lotPrice: 0 }))
    const plan = planCostImport(items, [product('A1')], [])
    expect(plan.lots).toHaveLength(0)
    expect(plan.issues[0].issue).toBe(ISSUE.ZERO_PRICE)
  })

  it('รวมแถวที่ไม่นำเข้าตามรหัสและเหตุผล', () => {
    const issues = [10, 11, 12, 15].map((row) => ({ row, ex: 'A1', sku: '', name: 'x', issue: ISSUE.NO_PRODUCT }))
    const groups = groupIssues([...issues, { ...issues[0], row: 20, issue: ISSUE.NO_PRICE }])
    expect(groups.map((g) => g.rows.length)).toEqual([4, 1])
    expect(rowRanges(groups[0].rows)).toBe('10–12, 15')
  })
})

describe('planCostImport', () => {
  it('แยกล็อตใหม่ / เคยนำเข้า / ไม่นำเข้า / ควรตรวจ', () => {
    const { items } = parseCostFile(
      file({ ex: 'A1' }, { ex: 'A2', lotPrice: 50 }, { ex: 'A3' }, { ex: 'A1', doc: 'IM2', landed: null }, { ex: 'A1', doc: 'IM3', qty: 0 }),
    )
    const products = [product('A-1'), product('A-2')]
    const plan = planCostImport(items, products, [])
    expect(plan.lots.map((l) => l.productId)).toEqual(['A-1', 'A-2'])
    expect(plan.products).toBe(2)
    expect(plan.issues.map((x) => x.issue)).toEqual([ISSUE.NO_PRODUCT, ISSUE.NO_PRICE, ISSUE.BAD_QTY])
    expect(plan.warnings).toHaveLength(1)
    const again = planCostImport(items, products, [{ importKey: items[0].importKey }])
    expect(again).toMatchObject({ existing: 1 })
    expect(again.lots).toHaveLength(1)
  })
})
