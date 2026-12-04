import { describe, expect, it } from 'vitest'
import {
  cellHue,
  cellKey,
  defaultGaps,
  formatCellCode,
  gridLayout,
  isInsideZone,
  nextZoneCode,
  parsePlacementQty,
  matchingCells,
  parseCellCode,
  parseLegacyExport,
  parseLegacyLocation,
  placedQuantity,
  placementsByCell,
  placementsByProduct,
  pushUndo,
  planLegacyImport,
  planLocationImport,
  quantityGap,
  summarizeShelf,
  toggleGap,
  zoneUsage,
} from './shelf.js'

const zoneA = { code: 'A', name: '', cols: 12, levels: 6, gapAfter: [2, 4, 6, 8, 10], sortOrder: 1 }
const zoneB = { code: 'B', name: '', cols: 4, levels: 3, gapAfter: [], sortOrder: 2 }

const gp = { id: 'p1', sku: 'GP001', legacySku: '', name: 'GP001', onHand: 288 }
const gl = { id: 'p2', sku: 'GL-203 RI', legacySku: 'GL-203R', name: 'ไฟ GL 203', onHand: 50 }
const wx = { id: 'p3', sku: 'WX-106 QC', legacySku: '', name: 'WX-106 QC', onHand: 6, location: 'แร็ค A-07-2' }

const place = (productId, zoneCode, col, level, qty = null, id = `${productId}-${zoneCode}${col}${level}`) => ({
  id,
  productId,
  zoneCode,
  col,
  level,
  qty,
})

describe('รหัสช่อง', () => {
  it('จัดรูปแบบคอลัมน์ 2 หลัก', () => {
    expect(formatCellCode('A', 1, 6)).toBe('A-01-6')
    expect(formatCellCode('B', 12, 1)).toBe('B-12-1')
  })

  it('อ่านรหัสได้หลายรูปแบบ', () => {
    expect(parseCellCode('A-01-6')).toEqual({ zoneCode: 'A', col: 1, level: 6 })
    expect(parseCellCode(' a-1-6 ')).toEqual({ zoneCode: 'A', col: 1, level: 6 })
    expect(parseCellCode('A01-6')).toEqual({ zoneCode: 'A', col: 1, level: 6 })
    expect(parseCellCode('A-01-06')).toEqual({ zoneCode: 'A', col: 1, level: 6 })
  })

  it('รหัสไม่ครบหรือเป็นศูนย์ คืน null', () => {
    expect(parseCellCode('A4')).toBeNull()
    expect(parseCellCode('A-00-1')).toBeNull()
    expect(parseCellCode('')).toBeNull()
    expect(parseCellCode(null)).toBeNull()
    expect(parseCellCode('แร็ค A-01-6')).toBeNull()
  })

  it('location เดิม: หารหัสช่องในข้อความ ไม่มีชั้นคืน null', () => {
    expect(parseLegacyLocation('แร็ค A-07-2')).toEqual({ zoneCode: 'A', col: 7, level: 2 })
    expect(parseLegacyLocation('แลค A4')).toBeNull()
  })

  it('ตรวจว่าอยู่ในโซน', () => {
    expect(isInsideZone(zoneB, 4, 3)).toBe(true)
    expect(isInsideZone(zoneB, 5, 1)).toBe(false)
    expect(isInsideZone(zoneB, 1, 4)).toBe(false)
    expect(isInsideZone(undefined, 1, 1)).toBe(false)
  })
})

describe('ทางเดินและตำแหน่งใน grid', () => {
  it('แร็คติดกัน 2 หรือ 3 อัน และเลื่อนจุดแบ่ง', () => {
    expect(defaultGaps(6, 2)).toEqual([2, 4])
    expect(defaultGaps(7, 3)).toEqual([3, 6])
    expect(defaultGaps(6, 2, 1)).toEqual([1, 3, 5])
  })

  it('แทรกช่องทางเดินหลังคอลัมน์ที่กำหนด', () => {
    const layout = gridLayout({ cols: 4, gapAfter: [2] }, 80, 10)
    expect(layout.positions.slice(1)).toEqual([1, 2, 4, 5])
    expect(layout.template).toBe('minmax(80px, 1fr) minmax(80px, 1fr) 10px minmax(80px, 1fr) minmax(80px, 1fr)')
    expect(layout.minWidth).toBe(330)
  })

  it('เรียงกลับด้าน: คอลัมน์มากอยู่ซ้าย ทางเดินยังอยู่ระหว่างคู่คอลัมน์เดิม', () => {
    const layout = gridLayout({ cols: 5, gapAfter: [3] }, 80, 10, true)
    expect(layout.order).toEqual([5, 4, 3, 2, 1])
    expect(layout.gapKeys).toEqual([4, 3, 2, 1, 0])
    expect(layout.positions.slice(1)).toEqual([6, 5, 4, 2, 1])
    expect(layout.template).toBe('minmax(80px, 1fr) minmax(80px, 1fr) 10px minmax(80px, 1fr) minmax(80px, 1fr) minmax(80px, 1fr)')
  })

  it('ไม่แทรกทางเดินหลังคอลัมน์สุดท้าย', () => {
    expect(gridLayout({ cols: 2, gapAfter: [2] }).positions.slice(1)).toEqual([1, 2])
  })

  it('สลับเว้น/ติด', () => {
    expect(toggleGap({ cols: 6, gapAfter: [2, 4] }, 4)).toEqual([2])
    expect(toggleGap({ cols: 6, gapAfter: [4] }, 1)).toEqual([1, 4])
  })

  it('สีอัตโนมัติเหมือนผังเดิม (ชื่อเดียวกันได้สีเดียวกัน ไม่สนตัวพิมพ์)', () => {
    expect(cellHue('GP001')).toBe(cellHue('gp001'))
    expect(cellHue('GP001')).toBeGreaterThanOrEqual(0)
    expect(cellHue('GP001')).toBeLessThan(360)
  })
})

describe('จัดกลุ่มและสรุป', () => {
  const placements = [place('p1', 'A', 2, 6, 144), place('p1', 'A', 1, 6, 144), place('p2', 'A', 3, 6), place('p3', 'A', 3, 6, 6)]

  it('ช่องหนึ่งมีหลายสินค้า', () => {
    const byCell = placementsByCell(placements)
    expect(byCell.get('A-03-6').map((p) => p.productId)).toEqual(['p2', 'p3'])
  })

  it('สินค้าหนึ่งอยู่หลายช่อง เรียงตามรหัสช่อง', () => {
    expect(placementsByProduct(placements).get('p1').map((p) => p.col)).toEqual([1, 2])
  })

  it('ผลรวมจำนวนในผัง: ไม่ใส่จำนวนเลย = null', () => {
    expect(placedQuantity([place('p1', 'A', 1, 1, 1.25), place('p1', 'A', 2, 1, 2), place('p1', 'A', 3, 1)])).toBe(3.25)
    expect(placedQuantity([place('p1', 'A', 1, 1)])).toBeNull()
  })

  it('ยอดในผังต่างจากคงเหลือ', () => {
    expect(quantityGap(gp, [place('p1', 'A', 1, 6, 144), place('p1', 'A', 2, 6, 144)])).toBe(0)
    expect(quantityGap(gl, [place('p2', 'A', 3, 6, 48)])).toBe(-2)
    expect(quantityGap(gl, [place('p2', 'A', 3, 6)])).toBeNull()
  })

  it('สรุปทั้งหมด: เฉพาะสินค้าที่อยู่ในผัง ค้นหาได้', () => {
    const rows = summarizeShelf([wx, gp, gl], placements)
    expect(rows.map((r) => r.product.sku)).toEqual(['GL-203 RI', 'GP001', 'WX-106 QC'])
    expect(rows[1]).toMatchObject({ placed: 288, gap: 0 })
    expect(summarizeShelf([wx, gp, gl], placements, 'ไฟ').map((r) => r.product.id)).toEqual(['p2'])
  })

  it('ไม่มีสินค้าในผัง = ไม่มีแถว', () => {
    expect(summarizeShelf([gp], [])).toEqual([])
  })

  it('ช่องที่ตรงกับคำค้น', () => {
    expect([...matchingCells([gp, gl, wx], placements, 'gp0')].sort()).toEqual(['A-01-6', 'A-02-6'])
    expect(matchingCells([gp], placements, ' ').size).toBe(0)
  })

  it('อัตราการใช้ช่อง ไม่นับช่องที่ลบ', () => {
    const cells = [{ zoneCode: 'B', col: 1, level: 1, removed: true }, { zoneCode: 'B', col: 9, level: 1, removed: true }]
    expect(zoneUsage(zoneB, cells, [place('p1', 'B', 2, 1), place('p2', 'B', 2, 1), place('p3', 'A', 1, 1)])).toEqual({
      total: 11,
      used: 1,
    })
  })
})

describe('นำเข้าผังเดิม', () => {
  it('อ่าน JSON แบบเต็มและแบบ layout อย่างเดียว', () => {
    expect(parseLegacyExport('{"A-01-6":{"name":"GP001","qty":144}}').data.layout).toEqual({ 'A-01-6': { name: 'GP001', qty: 144 } })
    const full = parseLegacyExport('{"layout":{},"cfg":{"A":{"cols":4}},"labels":{},"colors":{}}')
    expect(full.data.cfg).toEqual({ A: { cols: 4 } })
    expect(parseLegacyExport('ไม่ใช่ json').error).toBeTruthy()
    expect(parseLegacyExport('[1]').error).toBeTruthy()
  })

  it('จับคู่สินค้าด้วยรหัส รหัสเดิม หรือชื่อ และบอกเหตุผลที่จับคู่ไม่ได้', () => {
    const data = {
      layout: {
        'A-01-6': { name: 'gp001', qty: 144 },
        'A-02-6': { name: 'GL-203R', qty: 48 },
        'A-03-6': { name: 'ไฟ  GL 203', qty: 2 },
        'A-04-6': { name: 'ไม่มีในระบบ', qty: 1 },
        'B-09-1': { name: 'GP001', qty: 1 },
        'X-1': { name: 'GP001', qty: 1 },
      },
      cfg: {},
      labels: {},
      colors: {},
    }
    const plan = planLegacyImport(data, [gp, gl], [zoneA, zoneB])
    expect(plan.placements.map((p) => [p.zoneCode, p.col, p.level, p.productId, p.qty])).toEqual([
      ['A', 1, 6, 'p1', 144],
      ['A', 2, 6, 'p2', 48],
      ['A', 3, 6, 'p2', 2],
    ])
    expect(plan.unmatched.map((u) => [u.code, u.reason])).toEqual([
      ['A-04-6', 'ไม่พบสินค้าในระบบ'],
      ['B-09-1', 'ช่องอยู่นอกผัง'],
      ['X-1', 'รหัสช่องไม่ถูกต้อง'],
    ])
  })

  it('จับคู่ชื่อที่เขียนต่างกันแค่ขีดหรือช่องว่าง ถ้าตรงกับสินค้าตัวเดียว', () => {
    const products = [
      { id: 'a', sku: 'GP-001', legacySku: null, name: 'GP-001' },
      { id: 'b', sku: 'GL-203RI', legacySku: null, name: 'GL-203RI' },
      { id: 'c', sku: 'GL-702T', legacySku: null, name: 'GL-702T' },
      { id: 'd', sku: 'GL-101I', legacySku: null, name: 'GL-101I' },
      { id: 'e', sku: 'X-1', legacySku: null, name: 'X-1' },
      { id: 'f', sku: 'X1', legacySku: null, name: 'X1 ตัวใหม่' },
      { id: 'g', sku: 'X 1', legacySku: null, name: 'X 1 รุ่นเก่า' },
    ]
    const data = {
      layout: {
        'A-01-6': { name: 'GP001', qty: 144 },
        'A-03-6': { name: 'GL-203 RI', qty: 48 },
        'A-01-2': { name: 'GL 702 T', qty: 44 },
        'A-07-6': { name: 'GL-101 I', qty: 96 },
        'A-07-2': { name: 'WX-106 QC', qty: 6 },
        'A-08-2': { name: 'x - 1', qty: 1 },
      },
      cfg: { A: { cols: 12, lv: 6, gaps: [2, 4, 6, 8, 10] } },
    }
    const plan = planLegacyImport(data, products, [zoneA])
    expect(plan.placements.map((p) => [cellKey(p), p.productId])).toEqual([
      ['A-01-2', 'c'],
      ['A-01-6', 'a'],
      ['A-03-6', 'b'],
      ['A-07-6', 'd'],
    ])
    expect(plan.unmatched.map((u) => [u.code, u.reason])).toEqual([
      ['A-07-2', 'ไม่พบสินค้าในระบบ'],
      ['A-08-2', 'ตรงกับสินค้าหลายรายการ'],
    ])
    // โซนที่ขนาดและทางเดินเหมือนเดิมไม่ต้องบันทึกซ้ำ
    expect(plan.zones).toEqual([])
  })

  it('นำขนาดโซน ทางเดิน ชื่อช่อง สี และช่องที่ลบมาด้วย', () => {
    const data = {
      layout: { 'C-02-1': { name: 'GP001', qty: 5 } },
      cfg: {
        B: { cols: 8, lv: 4, grp: 3, off: 0, removed: { 'B-08-4': 1 } },
        C: { cols: 3, lv: 2, gaps: [1, 9] },
      },
      labels: { 'B-01-1': 'หน้าประตู', 'B-02-1': 'B-02-1' },
      colors: { 'B-01-1': 200, 'B-02-2': 'g', 'B-03-3': 'x' },
    }
    const plan = planLegacyImport(data, [gp], [zoneA, zoneB])
    expect(plan.zones).toEqual([
      { code: 'B', name: '', cols: 8, levels: 4, gapAfter: [3, 6], sortOrder: 2, isNew: false },
      { code: 'C', name: '', cols: 3, levels: 2, gapAfter: [1], sortOrder: 3, isNew: true },
    ])
    expect(plan.cells).toEqual([
      { zoneCode: 'B', col: 1, level: 1, label: 'หน้าประตู', color: '200', removed: false },
      { zoneCode: 'B', col: 2, level: 2, label: '', color: 'gray', removed: false },
      { zoneCode: 'B', col: 8, level: 4, label: '', color: null, removed: true },
    ])
    expect(plan.placements).toHaveLength(1)
  })

  it('นำเข้าจาก location เดิม: ข้ามสินค้าที่อยู่ในผังแล้ว', () => {
    const plan = planLocationImport([wx, { ...gl, location: 'แลค A4' }, { ...gp, location: 'A-01-6' }], [zoneA], [place('p1', 'A', 5, 5)])
    expect(plan.placements.map((p) => [p.productId, p.col, p.level])).toEqual([['p3', 7, 2]])
    expect(plan.skipped.map((p) => p.id)).toEqual(['p2'])
  })
})

describe('ช่วยกรอก', () => {
  it('จำนวนในช่อง', () => {
    expect(parsePlacementQty('')).toBeNull()
    expect(parsePlacementQty(' 1,200.5 ')).toBe(1200.5)
    expect(parsePlacementQty('0')).toBe(0)
    expect(parsePlacementQty('-1')).toBeUndefined()
    expect(parsePlacementQty('1.234')).toBeUndefined()
    expect(parsePlacementQty('abc')).toBeUndefined()
  })

  it('รหัสโซนถัดไป', () => {
    expect(nextZoneCode([zoneA, zoneB])).toBe('C')
    expect(nextZoneCode([])).toBe('A')
  })
})

describe('ย้อนกลับการแก้โซน', () => {
  it('ล่าสุดอยู่ท้าย และเก็บไม่เกินจำนวนที่กำหนด', () => {
    expect(pushUndo([], 'a')).toEqual(['a'])
    expect(pushUndo(['a', 'b'], 'c', 2)).toEqual(['b', 'c'])
    const stack = ['a']
    pushUndo(stack, 'b')
    expect(stack).toEqual(['a'])
  })
})
