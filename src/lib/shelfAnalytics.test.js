import { describe, expect, it } from 'vitest'
import { cellKey } from './shelf.js'
import { COLOR_MODE, cellColors, goldenLevels, heatColor, slottingAdvice, statsByProduct, topMovers, usageByZone } from './shelfAnalytics.js'

const zoneA = { code: 'A', cols: 3, levels: 6, gapAfter: [] }
const zoneB = { code: 'B', cols: 2, levels: 2, gapAfter: [] }
const product = (id, extra = {}) => ({ id, sku: id.toUpperCase(), name: id, onHand: 10, reorderPoint: 0, active: true, ...extra })
const place = (productId, zoneCode, col, level, qty = null) => ({ id: `${productId}-${zoneCode}${col}${level}`, productId, zoneCode, col, level, qty })

describe('ชั้นหยิบง่าย', () => {
  it('ชั้น 2-4 หรือเท่าที่แร็คมี', () => {
    expect(goldenLevels(6)).toEqual({ min: 2, max: 4 })
    expect(goldenLevels(3)).toEqual({ min: 2, max: 3 })
    expect(goldenLevels(1)).toEqual({ min: 1, max: 1 })
  })
})

describe('สีต่อช่อง', () => {
  const products = [product('a', { onHand: 0 }), product('b', { onHand: 3, reorderPoint: 5 }), product('c')]
  const productMap = new Map(products.map((p) => [p.id, p]))
  const placements = [place('a', 'B', 1, 1), place('b', 'B', 1, 2, 3), place('c', 'B', 2, 2, 4)]
  const cells = [{ zoneCode: 'B', col: 2, level: 1, label: '', color: null, removed: true }]
  const args = { zones: [zoneB], cells, placements, productMap }

  it('ไม่รวมช่องที่ลบ ช่องว่างเป็นแผ่นบาง', () => {
    const colors = cellColors(COLOR_MODE.PRODUCT, args)
    expect([...colors.keys()].sort()).toEqual(['B-01-1', 'B-01-2', 'B-02-2'])
    expect(colors.get('B-01-1').filled).toBe(true)
    expect(colors.get('B-01-1').color).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('สต็อกต่ำ: หมด / ถึงจุดสั่งซื้อ / ปกติ', () => {
    const colors = cellColors(COLOR_MODE.STOCK, args)
    expect(colors.get('B-01-1').color).toBe('#475569')
    expect(colors.get('B-01-2').color).toBe('#dc2626')
    expect(colors.get('B-02-2').color).toBe('#16a34a')
  })

  it('ช่องว่าง / ยอดไม่ตรง', () => {
    const colors = cellColors(COLOR_MODE.CHECK, { ...args, placements: [...placements], zones: [{ ...zoneB, cols: 3 }] })
    expect(colors.get('B-03-1')).toEqual({ color: '#06b6d4', filled: false })
    expect(colors.get('B-01-1').color).toBe('#cbd5e1') // ไม่ได้ใส่จำนวน
    expect(colors.get('B-01-2').color).toBe('#86efac') // 3 = 3
    expect(colors.get('B-02-2').color).toBe('#f97316') // 4 ≠ 10
  })

  it('ความถี่การหยิบ: เทียบกับช่องที่หยิบบ่อยสุด', () => {
    const stats = statsByProduct([
      { productId: 'a', picks: 16, qty: 30 },
      { productId: 'b', picks: 4, qty: 4 },
    ])
    const colors = cellColors(COLOR_MODE.HEAT, { ...args, stats })
    expect(colors.get('B-01-1')).toEqual({ color: heatColor(1), filled: true, value: 16 })
    expect(colors.get('B-01-2')).toEqual({ color: heatColor(0.5), filled: true, value: 4 })
    expect(colors.get('B-02-2')).toEqual({ color: '#cbd5e1', filled: true, value: 0 })
    expect(heatColor(0)).toBe('#fde68a')
    expect(heatColor(1)).toBe('#dc2626')
  })
})

describe('สถิติ', () => {
  it('อัตราการใช้ช่องต่อโซน ไม่นับช่องที่ลบ', () => {
    const cells = [{ zoneCode: 'B', col: 2, level: 2, removed: true }]
    const usage = usageByZone([zoneA, zoneB], cells, [place('x', 'B', 1, 1), place('y', 'B', 1, 1)])
    expect(usage.map((u) => [u.zone.code, u.used, u.total])).toEqual([
      ['A', 0, 18],
      ['B', 1, 3],
    ])
  })

  it('สินค้าเบิกบ่อย รวมตัวที่ยังไม่อยู่ในผัง', () => {
    const stats = statsByProduct([
      { productId: 'a', picks: 3, qty: 10 },
      { productId: 'b', picks: 9, qty: 1 },
      { productId: 'c', picks: 3, qty: 20 },
    ])
    const rows = topMovers([product('a'), product('b'), product('c'), product('d')], [place('a', 'A', 1, 1)], stats, 2)
    expect(rows.map((r) => [r.product.id, r.picks, r.placements.length])).toEqual([
      ['b', 9, 0],
      ['c', 3, 0],
    ])
  })
})

describe('คำแนะนำจัดวาง', () => {
  const products = ['f1', 'f2', 's1', 's2', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((id) => product(id))
  const stats = statsByProduct([
    { productId: 'f1', picks: 50 },
    { productId: 'f2', picks: 40 },
    ...['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((id) => ({ productId: id, picks: 1 })),
  ])

  it('สินค้าขายเร็วที่อยู่ชั้นบน/ล่าง แนะนำช่องว่างชั้นหยิบง่ายที่ใกล้สุด', () => {
    const placements = [
      place('f1', 'A', 3, 6),
      place('f2', 'A', 1, 1),
      place('s1', 'A', 2, 3),
      ...['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((id, i) => place(id, 'A', (i % 3) + 1, 5 + Math.floor(i / 3))),
    ]
    const advice = slottingAdvice({ zones: [zoneA], cells: [], placements, products, stats })
    expect(advice.fastCount).toBe(2)
    expect(advice.moveDown.map((m) => [m.product.id, cellKey(m.from), m.target && cellKey(m.target)])).toEqual([
      ['f1', 'A-03-6', 'A-03-4'],
      ['f2', 'A-01-1', 'A-01-2'],
    ])
    expect(advice.idleGolden.map((r) => r.product.id)).toEqual(['s1'])
  })

  it('ไม่มีช่องว่างชั้นหยิบง่าย → แนะนำสลับกับสินค้าที่ไม่มีการเบิก', () => {
    const placements = [place('f1', 'B', 1, 1), place('s1', 'B', 1, 2), place('s2', 'B', 2, 2)]
    const advice = slottingAdvice({ zones: [zoneB], cells: [], placements, products, stats })
    expect(advice.moveDown).toHaveLength(1)
    expect(advice.moveDown[0].target).toBeNull()
    expect(advice.moveDown[0].swapWith.product.id).toBe('s1')
  })

  it('สินค้าที่มีช่องอยู่ชั้นหยิบง่ายอยู่แล้วไม่ต้องย้าย', () => {
    const placements = [place('f1', 'A', 1, 6), place('f1', 'A', 2, 3)]
    expect(slottingAdvice({ zones: [zoneA], cells: [], placements, products, stats }).moveDown).toEqual([])
  })
})
