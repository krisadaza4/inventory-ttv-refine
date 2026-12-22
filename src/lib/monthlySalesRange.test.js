import { describe, expect, it } from 'vitest'
import { buildIssueRows, rangeDays, sortIssueRows } from './monthlySales.js'
import { issueRangeSheet } from './spreadsheet.js'

const products = [
  { id: 1, sku: 'A', name: 'สินค้า A' },
  { id: 2, sku: 'B', name: 'สินค้า B' },
  { id: 3, sku: 'C', name: 'สินค้า C' },
]
const movements = [
  { productId: 1, quantity: 5 },
  { productId: 1, quantity: 2.5 },
  { productId: 2, quantity: 40 },
]

describe('ยอดเบิกออกตามช่วงวันที่', () => {
  it('นับจำนวนวันรวมวันแรกและวันสุดท้าย', () => {
    expect(rangeDays({ from: '2026-09-10', to: '2026-10-14' })).toBe(35)
    expect(rangeDays({ from: '2026-09-10', to: '2026-09-10' })).toBe(1)
    expect(rangeDays({ from: '2026-09-10', to: '' })).toBeNull()
  })

  it('รวมยอดและจำนวนครั้งต่อสินค้า ไม่แสดงสินค้าที่ไม่มีการเบิก', () => {
    const rows = buildIssueRows(products, movements, { from: '2026-09-01', to: '2026-09-10' })
    expect(rows.map((r) => [r.product.sku, r.total, r.count, r.perDay])).toEqual([
      ['A', 7.5, 2, 0.75],
      ['B', 40, 1, 4],
    ])
  })

  it('เลือกวันเดียวฝั่งเดียว ไม่คำนวณเฉลี่ย/วัน', () => {
    expect(buildIssueRows(products, movements, { from: '2026-09-01', to: '' })[0].perDay).toBeNull()
  })

  it('เรียงตามยอดและรหัส แล้วส่งออก Excel ได้', () => {
    const rows = buildIssueRows(products, movements, { from: '', to: '' })
    expect(sortIssueRows(rows, 'total', 'desc').map((r) => r.product.sku)).toEqual(['B', 'A'])
    expect(sortIssueRows(rows, 'sku', 'asc').map((r) => r.product.sku)).toEqual(['A', 'B'])
    const sheet = issueRangeSheet(rows)
    expect(sheet).toHaveLength(3)
    expect(sheet[0].map((c) => c.value)).toEqual(['รหัสสินค้า', 'ชื่อสินค้า', 'คงเหลือ', 'รอซ่อม', 'ยอดรวม', 'เบิกออก', 'จำนวนครั้ง', 'เฉลี่ย/วัน'])
  })
})
