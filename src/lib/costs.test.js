import { describe, expect, it } from 'vitest'
import {
  COST_FILTER,
  COST_SOURCE,
  buildCostRows,
  costsByCategory,
  filterCostRows,
  formatMoney,
  formatUnitCost,
  parseUnitCost,
  sortCostRows,
  summarizeCosts,
  toCostHistory,
  toManualCostRow,
  toProductCost,
} from './costs.js'

const product = (id, sku, onHand, repairQty = 0, category = 'สินค้าออนไลน์') => ({ id, sku, onHand, repairQty, category })

const products = [
  product('a', 'AP-005', 2228),
  product('b', 'AP-001B', 6546, 4),
  product('c', 'AP-003-A01', 10, 0, 'อะไหล่'),
  product('d', 'AP-004 เกรดB', 0, 0, 'อะไหล่'),
  product('e', 'X-NEG', -3),
]
const costs = [
  { productId: 'a', unitCost: 611.59, source: COST_SOURCE.EXPRESS },
  { productId: 'b', unitCost: 260.59, source: COST_SOURCE.EXPRESS },
  { productId: 'e', unitCost: 10, source: COST_SOURCE.MANUAL },
]

describe('parseUnitCost', () => {
  it('รับตัวเลขและเครื่องหมายคั่นหลักพัน', () => {
    expect(parseUnitCost('260.59')).toEqual({ value: 260.59 })
    expect(parseUnitCost(' 1,234.5 ')).toEqual({ value: 1234.5 })
    expect(parseUnitCost('0')).toEqual({ value: 0 })
    expect(parseUnitCost('22.7051')).toEqual({ value: 22.7051 })
  })

  it('ปฏิเสธค่าว่าง ค่าติดลบ ตัวอักษร และทศนิยมเกิน 4 ตำแหน่ง', () => {
    expect(parseUnitCost('').error).toBe('กรุณากรอกราคาทุน')
    expect(parseUnitCost('-5').error).toMatch('0 ขึ้นไป')
    expect(parseUnitCost('abc').error).toMatch('ตัวเลข')
    expect(parseUnitCost('1.23456').error).toMatch('4 ตำแหน่ง')
    expect(parseUnitCost('99999999999').error).toMatch('มากเกินไป')
  })
})

describe('buildCostRows / summarizeCosts', () => {
  const rows = buildCostRows(products, costs)

  it('มูลค่า = คงเหลือในระบบ × ทุนต่อหน่วย (คงเหลือติดลบคิดเป็น 0)', () => {
    expect(rows[0].value).toBe(1362622.52)
    expect(rows[1].value).toBe(1705822.14)
    expect(rows[1].repairValue).toBe(1042.36)
    expect(rows[2].unitCost).toBeNull()
    expect(rows[2].value).toBeNull()
    expect(rows[4].value).toBe(0)
  })

  it('สรุปมูลค่ารวมและจำนวนที่ยังไม่มีทุน', () => {
    expect(summarizeCosts(rows)).toEqual({
      count: 5,
      withCost: 3,
      missing: 2,
      missingWithStock: 1,
      stockValue: 3068444.66,
      repairValue: 1042.36,
    })
  })

  it('แยกตามหมวดหมู่ เรียงมูลค่ามากก่อน', () => {
    const groups = costsByCategory(rows)
    expect(groups.map((g) => g.category)).toEqual(['สินค้าออนไลน์', 'อะไหล่'])
    expect(groups[1]).toEqual({ category: 'อะไหล่', count: 2, withCost: 0, stockValue: 0, repairValue: 0 })
  })

  it('กรองมีทุน / ยังไม่มีทุน / ยังไม่มีทุนแต่มีของ', () => {
    expect(filterCostRows(rows, COST_FILTER.ALL)).toHaveLength(5)
    expect(filterCostRows(rows, COST_FILTER.WITH).map((r) => r.product.id)).toEqual(['a', 'b', 'e'])
    expect(filterCostRows(rows, COST_FILTER.MISSING).map((r) => r.product.id)).toEqual(['c', 'd'])
    expect(filterCostRows(rows, COST_FILTER.MISSING_STOCK).map((r) => r.product.id)).toEqual(['c'])
  })

  it('เรียงตามมูลค่า ค่าว่างอยู่ท้ายทั้งสองทิศ', () => {
    expect(sortCostRows(rows, 'value', 'desc').map((r) => r.product.id)).toEqual(['b', 'a', 'e', 'c', 'd'])
    expect(sortCostRows(rows, 'value', 'asc').map((r) => r.product.id)).toEqual(['e', 'a', 'b', 'c', 'd'])
    expect(sortCostRows(rows, 'sku', 'asc')[0].product.sku).toBe('AP-001B')
  })
})

describe('mappers', () => {
  it('แปลงแถวจากฐานข้อมูล', () => {
    expect(
      toProductCost({ product_id: 'a', unit_cost: '611.5900', source: 'express', express_code: 'AP005', note: null, updated_at: 't' }),
    ).toEqual({ productId: 'a', unitCost: 611.59, source: 'express', expressCode: 'AP005', note: '', updatedAt: 't' })
    expect(toCostHistory({ id: 1, product_id: 'a', old_cost: null, new_cost: '10.0000', source: 'manual', changed_at: 't' })).toEqual({
      id: 1,
      productId: 'a',
      oldCost: null,
      newCost: 10,
      source: 'manual',
      changedAt: 't',
    })
  })

  it('ทุนที่กรอกเองส่งเฉพาะคอลัมน์ที่อนุญาต', () => {
    expect(toManualCostRow({ productId: 'a', unitCost: 12.5, note: '  ' })).toEqual({
      product_id: 'a',
      unit_cost: 12.5,
      source: 'manual',
      express_code: null,
      note: null,
    })
  })
})

describe('format', () => {
  it('เงินบาท 2 ตำแหน่ง ทุนต่อหน่วยไม่เกิน 4 ตำแหน่ง', () => {
    expect(formatMoney(1368732.02)).toBe('1,368,732.02')
    expect(formatMoney(5)).toBe('5.00')
    expect(formatUnitCost(22.7051)).toBe('22.7051')
    expect(formatUnitCost(260.5)).toBe('260.50')
  })
})
