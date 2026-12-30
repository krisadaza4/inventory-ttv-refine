import { describe, expect, it } from 'vitest'
import {
  COST_FILTER,
  allocateLots,
  buildCostRows,
  costsByCategory,
  filterCostRows,
  formatMoney,
  formatUnitCost,
  parseLotQty,
  parseUnitCost,
  sortCostRows,
  summarizeCosts,
  toCostLot,
  toLotHistory,
  toLotInsertRow,
  toLotUpdateRow,
} from './costs.js'

const product = (id, sku, onHand, repairQty = 0, category = 'สินค้าออนไลน์') => ({ id, sku, onHand, repairQty, category })
const lot = (id, productId, lotDate, qty, unitCost) => ({ id, productId, lotDate, lotNo: id, qty, unitCost })

const products = [
  product('a', 'P-005', 300),
  product('b', 'P-001', 120, 2),
  product('c', 'P-003-A01', 10, 0, 'อะไหล่'),
  product('d', 'P-004', 0, 0, 'อะไหล่'),
  product('e', 'X-NEG', -3),
]
const lots = [
  lot('a1', 'a', '2025-05-20', 500, 250),
  lot('a2', 'a', '2026-12-06', 200, 280),
  lot('b1', 'b', '2026-01-01', 100, 10),
  lot('e1', 'e', '2026-01-01', 5, 10),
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

describe('parseLotQty', () => {
  it('ว่างได้ ต้องมากกว่า 0', () => {
    expect(parseLotQty('')).toEqual({ value: null })
    expect(parseLotQty('5,500')).toEqual({ value: 5500 })
    expect(parseLotQty('0').error).toMatch('มากกว่า 0')
    expect(parseLotQty('-1').error).toMatch('มากกว่า 0')
    expect(parseLotQty('1.234').error).toMatch('2 ตำแหน่ง')
  })
})

describe('allocateLots', () => {
  it('ของที่เหลือมาจากล็อตใหม่สุดก่อน', () => {
    const r = allocateLots(300, lots.slice(0, 2))
    expect(r.lots.map((l) => [l.id, l.remaining, l.value])).toEqual([
      ['a2', 200, 56000],
      ['a1', 100, 25000],
    ])
    expect(r).toMatchObject({ value: 81000, extraQty: 0 })
    expect(r.lots.map((l) => l.issued)).toEqual([0, 400])
  })

  it('ของเกินจำนวนรับเข้า: ส่วนเกินใช้ราคาเฉลี่ยถ่วงน้ำหนัก', () => {
    const r = allocateLots(1000, [lot('x', 'p', '2026-01-01', 100, 10), lot('y', 'p', '2026-02-01', 300, 20)])
    expect(r).toMatchObject({ extraQty: 600, extraCost: 17.5, extraValue: 10500, value: 17500 })
  })

  it('ล็อตไม่ระบุจำนวน รับส่วนที่เหลือทั้งหมด', () => {
    const r = allocateLots(150, [lot('old', 'p', '2025-01-01', null, 10), lot('new', 'p', '2026-01-01', 100, 20)])
    expect(r.lots.map((l) => l.remaining)).toEqual([100, 50])
    expect(r.lots.map((l) => l.issued)).toEqual([0, null])
    expect(r).toMatchObject({ value: 2500, extraQty: 0 })
    // วันที่ใหม่กว่าก็ไม่แย่งของจากล็อตที่ระบุจำนวน
    const newest = allocateLots(150, [lot('open', 'p', '2026-12-01', null, 10), lot('known', 'p', '2026-01-01', 100, 20)])
    expect(newest.lots.map((l) => [l.id, l.remaining])).toEqual([['open', 50], ['known', 100]])
  })

  it('ไม่มีของ / ติดลบ / ทศนิยม', () => {
    expect(allocateLots(-3, lots.slice(0, 1))).toMatchObject({ value: 0, extraQty: 0 })
    expect(allocateLots(0.3, [lot('x', 'p', '2026-01-01', 0.1, 1), lot('y', 'p', '2026-01-02', 0.2, 1)])).toMatchObject({ value: 0.3, extraQty: 0 })
  })
})

describe('buildCostRows / summarizeCosts', () => {
  const rows = buildCostRows(products, lots)

  it('มูลค่าและช่วงราคาของล็อตที่ยังเหลือ', () => {
    expect(rows[0]).toMatchObject({ value: 81000, minCost: 250, maxCost: 280, liveLots: 2 })
    // 100 × 10 + เกิน 20 × 10
    expect(rows[1]).toMatchObject({ value: 1200, extraQty: 20, liveLots: 1, repairValue: 20 })
    expect(rows[2]).toMatchObject({ hasCost: false, value: null, minCost: null })
    expect(rows[4]).toMatchObject({ hasCost: true, value: 0, liveLots: 0, maxCost: 10 })
  })

  it('สรุปมูลค่ารวม จำนวนที่ยังไม่มีทุน และราคาประมาณ', () => {
    expect(summarizeCosts(rows)).toEqual({
      count: 5,
      withCost: 3,
      missing: 2,
      missingWithStock: 1,
      estimated: 1,
      stockValue: 82200,
      repairValue: 20,
    })
  })

  it('แยกตามหมวดหมู่ เรียงมูลค่ามากก่อน', () => {
    const groups = costsByCategory(rows)
    expect(groups.map((g) => g.category)).toEqual(['สินค้าออนไลน์', 'อะไหล่'])
    expect(groups[1]).toEqual({ category: 'อะไหล่', count: 2, withCost: 0, stockValue: 0, repairValue: 0 })
  })

  it('ตัวกรอง', () => {
    const ids = (filter) => filterCostRows(rows, filter).map((r) => r.product.id)
    expect(ids(COST_FILTER.ALL)).toHaveLength(5)
    expect(ids(COST_FILTER.WITH)).toEqual(['a', 'b', 'e'])
    expect(ids(COST_FILTER.MULTI)).toEqual(['a'])
    expect(ids(COST_FILTER.ESTIMATED)).toEqual(['b'])
    expect(ids(COST_FILTER.MISSING)).toEqual(['c', 'd'])
    expect(ids(COST_FILTER.MISSING_STOCK)).toEqual(['c'])
  })

  it('เรียงตามมูลค่า ค่าว่างอยู่ท้ายทั้งสองทิศ', () => {
    expect(sortCostRows(rows, 'value', 'desc').map((r) => r.product.id)).toEqual(['a', 'b', 'e', 'c', 'd'])
    expect(sortCostRows(rows, 'value', 'asc').map((r) => r.product.id)).toEqual(['e', 'b', 'a', 'c', 'd'])
    expect(sortCostRows(rows, 'unitCost', 'desc')[0].product.id).toBe('a')
  })
})

describe('mappers', () => {
  it('แปลงแถวจากฐานข้อมูล', () => {
    expect(
      toCostLot({ id: 'l', product_id: 'a', lot_date: '2026-01-01', lot_no: null, qty: null, unit_cost: '11.5900', source: 'import', import_key: 'k', note: null, created_at: 't', updated_at: 't' }),
    ).toMatchObject({ id: 'l', productId: 'a', lotNo: '', qty: null, unitCost: 11.59, importKey: 'k', note: '' })
    expect(
      toLotHistory({ id: 1, product_id: 'a', action: 'insert', old_lot: null, new_lot: { lot_date: '2026-01-01', lot_no: null, qty: 5, unit_cost: 2 }, changed_at: 't' }),
    ).toEqual({ id: 1, productId: 'a', action: 'insert', oldLot: null, newLot: { lotDate: '2026-01-01', lotNo: '', qty: 5, unitCost: 2 }, changedAt: 't' })
  })

  it('เพิ่มจากไฟล์ = import แก้เอง = manual และไม่ส่งสินค้า/กุญแจตอนแก้', () => {
    const data = { productId: 'a', lotDate: '2026-01-01', lotNo: ' ', qty: 5, unitCost: 2, note: '' }
    expect(toLotInsertRow({ ...data, importKey: 'k' })).toMatchObject({ product_id: 'a', source: 'import', import_key: 'k', lot_no: null })
    expect(toLotInsertRow(data)).toMatchObject({ source: 'manual', import_key: null })
    expect(Object.keys(toLotUpdateRow(data)).sort()).toEqual(['lot_date', 'lot_no', 'note', 'qty', 'source', 'unit_cost'])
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
