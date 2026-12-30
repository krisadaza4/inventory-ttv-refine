import { describe, expect, it } from 'vitest'
import {
  shelfSheet,
  shelfAnalyticsSheets,
  backupSheets,
  exportFileName,
  issueSummarySheet,
  movementSheet,
  productSheet,
} from './spreadsheet.js'

const values = (row) => row.map((cell) => cell.value)

describe('productSheet', () => {
  const products = [
    {
      sku: '00123',
      barcode: '0885123456789',
      name: 'น้ำดื่ม',
      category: 'เครื่องดื่ม',
      unit: 'ขวด',
      reorderPoint: 10,
      onHand: 4,
      repairQty: 3,
      avgMonthlySales: 12.5,
      active: true,
    },
    { sku: 'US-2', barcode: null, name: 'สบู่', category: 'ของใช้', unit: 'ก้อน', reorderPoint: 0, onHand: 2.5, active: false },
  ]

  it('แถวแรกเป็นหัวคอลัมน์ภาษาไทย ตัวหนา', () => {
    const [header] = productSheet(products)
    expect(values(header)).toEqual([
      'รหัสสินค้า',
      'บาร์โค้ด',
      'ชื่อสินค้า',
      'หมวดหมู่',
      'หมวดย่อย',
      'หน่วย',
      'โลเคชั่น',
      'คงเหลือ (ของดี)',
      'รอซ่อม',
      'จุดสั่งซื้อ',
      'ขายเฉลี่ย/เดือน',
      'สถานะสต็อก',
      'การใช้งาน',
    ])
    expect(header.every((cell) => cell.fontWeight === 'bold')).toBe(true)
  })

  it('รหัสและบาร์โค้ดเป็นข้อความ (Excel ไม่ตัดเลข 0 ข้างหน้า)', () => {
    const [, row] = productSheet(products)
    expect(row[0]).toMatchObject({ value: '00123', type: String })
    expect(row[1]).toMatchObject({ value: '0885123456789', type: String })
  })

  it('จำนวนเป็นตัวเลข และสถานะเป็นข้อความไทย', () => {
    const [, first, second] = productSheet(products)
    expect(first[4]).toMatchObject({ value: '', type: String })
    expect(first[7]).toMatchObject({ value: 4, type: Number })
    expect(first[8]).toMatchObject({ value: 3, type: Number })
    expect(first[9]).toMatchObject({ value: 10, type: Number })
    expect(first[10]).toMatchObject({ value: 12.5, type: Number })
    expect(values(first).slice(11)).toEqual(['ใกล้หมด', 'ใช้งาน'])
    expect(second[7].value).toBe(2.5)
    expect(second[8].value).toBe(0)
    expect(second[10]).toMatchObject({ value: '', type: String })
    expect(values(second).slice(11)).toEqual(['ปกติ', 'ปิดใช้งาน'])
  })

  it('ไม่มีบาร์โค้ด เป็นช่องว่าง', () => {
    const [, , row] = productSheet(products)
    expect(row[1].value).toBe('')
  })

  it('ไม่มีสินค้า มีแต่หัวคอลัมน์', () => {
    expect(productSheet([])).toHaveLength(1)
  })
})

describe('movementSheet', () => {
  const movements = [
    {
      movementDate: '2026-09-29',
      createdAt: '2026-09-29T02:05:00Z',
      productSku: '00123',
      productName: 'น้ำดื่ม',
      type: 'out',
      quantity: 3,
      balance: 0,
      unit: 'ขวด',
      recordedByName: 'มานี',
      note: null,
      productCategory: 'เครื่องดื่ม',
    },
    {
      movementDate: '2026-09-28',
      productSku: 'US-2',
      productName: 'สบู่',
      type: 'adjust',
      quantity: -1.5,
      unit: 'ก้อน',
      recordedByName: 'สมชาย',
      note: 'นับสต็อก',
    },
  ]

  it('หัวคอลัมน์ภาษาไทย', () => {
    expect(values(movementSheet(movements)[0])).toEqual([
      'วันที่',
      'เวลา',
      'รหัสสินค้า',
      'ชื่อสินค้า',
      'ประเภท',
      'จำนวน (+/−)',
      'คงเหลือ',
      'หน่วย',
      'ผู้บันทึก',
      'หมายเหตุ',
      'หมวดหมู่',
    ])
  })

  it('บันทึกย้อนหลังคนละวัน: คอลัมน์เวลาใส่วันที่บันทึกด้วย', () => {
    const [, late] = movementSheet([{ ...movements[0], movementDate: '2026-09-27' }])
    expect(values(late)[1]).toBe('29 ก.ย. 2569 09:05')
  })

  it('วันที่ พ.ศ., เวลาบันทึก (เวลาไทย), ประเภทไทย, จำนวนมีเครื่องหมายตามประเภท', () => {
    const [, out, adjust] = movementSheet(movements)
    expect(values(out)).toEqual(['29 ก.ย. 2569', '09:05', '00123', 'น้ำดื่ม', 'เบิกออก', -3, 0, 'ขวด', 'มานี', '', 'เครื่องดื่ม'])
    expect(values(adjust)).toEqual(['28 ก.ย. 2569', '', 'US-2', 'สบู่', 'ปรับยอด', -1.5, '', 'ก้อน', 'สมชาย', 'นับสต็อก', ''])
    expect(out[2].type).toBe(String)
    expect(out[5].type).toBe(Number)
  })
})

describe('exportFileName', () => {
  it('ชื่อไฟล์ตามชนิดและวันที่', () => {
    expect(exportFileName('products', '2026-09-29')).toBe('inventory-products-2026-09-29.xlsx')
    expect(exportFileName('movements', '2026-09-29')).toBe('inventory-movements-2026-09-29.xlsx')
  })
})

describe('monthlySalesSheet', () => {
  it('หัวคอลัมน์สต็อก + 12 เดือน + รวม + เฉลี่ย เดือนว่างเป็นช่องว่าง', async () => {
    const { monthlySalesSheet } = await import('./spreadsheet.js')
    const months = Array(12).fill(null)
    months[0] = 205
    const [head, row] = monthlySalesSheet([{ product: { sku: 'A', name: 'เอ', onHand: 12, repairQty: 3 }, months, total: 205, average: 17.08 }])
    expect(head).toHaveLength(19)
    expect(head.slice(2, 5).map((c) => c.value)).toEqual(['คงเหลือ', 'รอซ่อม', 'ยอดรวม'])
    expect(row.slice(2, 5).map((c) => c.value)).toEqual([12, 3, 15])
    expect(head[5].value).toBe('ม.ค.')
    expect(row[5]).toMatchObject({ value: 205, type: Number })
    expect(row[6]).toMatchObject({ value: '', type: String })
    expect(row[18]).toMatchObject({ value: 17.08, type: Number })
  })
})

describe('backupSheets', () => {
  const products = [
    {
      id: 'p1',
      sku: 'A-1',
      legacySku: 'OLD-1',
      imagePath: 'products/p1.jpg',
      barcode: '',
      name: 'เอ',
      category: 'ไม่ระบุ',
      unit: 'ชิ้น',
      location: '',
      onHand: 3,
      repairQty: 0,
      reorderPoint: 1,
      avgMonthlySales: null,
      active: false,
    },
  ]
  const movements = [
    {
      movementDate: '2026-10-02',
      productSku: 'A-1',
      productName: 'เอ',
      type: 'in',
      quantity: 3,
      unit: 'ชิ้น',
      recordedByName: 'admin',
      note: '',
    },
  ]
  const sales = [{ productId: 'p1', year: 2026, month: 1, quantity: 205 }]

  it('3 แผ่นงาน หัวตารางค้าง', () => {
    const sheets = backupSheets({ products, movements, sales })
    expect(sheets.map((s) => s.sheet)).toEqual(['สินค้า', 'ประวัติ', 'ยอดขายรายเดือน'])
    expect(sheets.every((s) => s.stickyRowsCount === 1)).toBe(true)
    expect(sheets[1].data).toHaveLength(2)
  })

  it('สินค้ามีรหัสเดิม ไฟล์รูป และรหัสระบบต่อท้าย รวมที่ปิดใช้งาน', () => {
    const [head, row] = backupSheets({ products, movements, sales })[0].data
    expect(values(head).slice(-3)).toEqual(['รหัสเดิม', 'ไฟล์รูป', 'รหัสระบบ'])
    expect(values(row).slice(-3)).toEqual(['OLD-1', 'products/p1.jpg', 'p1'])
    expect(values(row)).toContain('ปิดใช้งาน')
  })

  it('ยอดขาย: ปี พ.ศ. ชื่อเดือนไทย และรหัสสินค้า', () => {
    const [, row] = backupSheets({ products, movements, sales })[2].data
    expect(values(row)).toEqual(['A-1', 'เอ', 2569, 'ม.ค.', 205])
  })
})


describe('issueSummarySheet', () => {
  const summary = {
    rows: [{ sku: 'A01', name: 'ฝา', recorder: 'Admin', morning: 3, afternoon: 2, total: 5, unit: 'ชิ้น' }],
    total: { unit: 'ชิ้น', morning: 3, afternoon: 2, total: 5 },
  }

  it('หัวคอลัมน์ แถว และแถวรวม', () => {
    const sheet = issueSummarySheet(summary)
    expect(values(sheet[0])).toEqual(['รหัสสินค้า', 'ชื่อสินค้า', 'เช้า', 'บ่าย', 'รวม', 'หน่วย'])
    expect(values(sheet[1])).toEqual(['A01', 'ฝา', 3, 2, 5, 'ชิ้น'])
    expect(values(sheet[2])).toEqual(['รวมทั้งหมด', '', 3, 2, 5, 'ชิ้น'])
  })

  it('แยกตามผู้บันทึก มีคอลัมน์ผู้บันทึก', () => {
    const sheet = issueSummarySheet({ ...summary, total: null }, { byRecorder: true })
    expect(values(sheet[0])).toContain('ผู้บันทึก')
    expect(values(sheet[1])).toEqual(['A01', 'ฝา', 'Admin', 3, 2, 5, 'ชิ้น'])
    expect(sheet).toHaveLength(2)
  })
})

describe('shelfSheet', () => {
  it('หนึ่งแถวต่อสินค้า ตำแหน่งพร้อมจำนวน', () => {
    const product = { sku: 'GP001', name: 'GP001', unit: 'ชิ้น', onHand: 288 }
    const rows = [{ product, placed: 144, gap: -144, placements: [{ zoneCode: 'A', col: 1, level: 6, qty: 144 }, { zoneCode: 'A', col: 2, level: 6, qty: null }] }]
    const sheet = shelfSheet(rows, (p) => `${p.zoneCode}-${String(p.col).padStart(2, '0')}-${p.level}`)
    expect(sheet).toHaveLength(2)
    expect(sheet[1].map((c) => c.value)).toEqual(['GP001', 'GP001', 'ชิ้น', 288, 144, -144, 2, 'A-01-6 (144), A-02-6'])
  })
})

describe('shelfAnalyticsSheets', () => {
  it('สามแผ่น: เบิกบ่อย คำแนะนำ การใช้ช่อง', () => {
    const codeOf = (p) => `${p.zoneCode}-${String(p.col).padStart(2, '0')}-${p.level}`
    const gp = { sku: 'GP-001', name: 'เตา', onHand: 10 }
    const gl = { sku: 'GL-1', name: 'GL', onHand: 3 }
    const sheets = shelfAnalyticsSheets(
      {
        period: 90,
        movers: [{ product: gp, picks: 12, qty: 40, placements: [{ zoneCode: 'A', col: 1, level: 6 }] }],
        advice: {
          moveDown: [{ product: gp, picks: 12, from: { zoneCode: 'A', col: 1, level: 6 }, target: { zoneCode: 'A', col: 1, level: 3 }, swapWith: null }],
          idleGolden: [{ product: gl, placement: { zoneCode: 'A', col: 2, level: 3 } }],
        },
        usage: [{ zone: { code: 'A', name: '' }, used: 3, total: 72, ratio: 3 / 72 }],
      },
      codeOf,
    )
    expect(sheets.map((s) => s.sheet)).toEqual(['เบิกบ่อย', 'คำแนะนำจัดวาง', 'การใช้ช่อง'])
    expect(values(sheets[0].data[1])).toEqual([1, 'GP-001', 'เตา', 12, 40, 10, 'A-01-6'])
    expect(values(sheets[1].data[1]).slice(-2)).toEqual(['A-01-6', 'ช่องว่าง A-01-3'])
    expect(values(sheets[1].data[2])[0]).toBe('ไม่มีการเบิกแต่อยู่ชั้นหยิบง่าย')
    expect(values(sheets[2].data[1])).toEqual(['A', '', 3, 72, 4.2])
  })
})
