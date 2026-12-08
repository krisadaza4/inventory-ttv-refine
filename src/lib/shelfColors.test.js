import { describe, expect, it } from 'vitest'
import { CELL_COLORS, NO_COLOR, cellFill, hslToHex, isValidCellColor, lighten, planLegacyImport, textOn } from './shelf.js'

describe('สีช่องผังชั้นวาง', () => {
  it('จานสีมีมากกว่า 30 สี ไม่ซ้ำ และเป็น #rrggbb ทั้งหมด', () => {
    expect(CELL_COLORS.length).toBeGreaterThanOrEqual(30)
    expect(new Set(CELL_COLORS.map((c) => c.value)).size).toBe(CELL_COLORS.length)
    for (const c of CELL_COLORS) expect(c.value).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('ค่าที่ฐานข้อมูลยอมรับ', () => {
    for (const v of [null, 'none', 'gray', '0', '359', '#ef4444']) expect(isValidCellColor(v)).toBe(true)
    for (const v of ['360', '#EF4444', 'red', '#fff']) expect(isValidCellColor(v)).toBe(false)
  })

  it('"ไม่มีสี" ไม่มีพื้นแม้มีสินค้า', () => {
    expect(cellFill({ color: NO_COLOR }, 'SKU-1')).toBeNull()
  })

  it('อัตโนมัติ: มีสินค้าได้สีตามรหัส ช่องว่างไม่มีสี', () => {
    expect(cellFill({ color: null }, 'SKU-1')).toMatch(/^#[0-9a-f]{6}$/)
    expect(cellFill({ color: null }, 'SKU-1')).toBe(cellFill(undefined, 'SKU-1'))
    expect(cellFill({ color: null }, null)).toBeNull()
  })

  it('สีที่เลือกและค่าเดิมคืนเป็น hex คงที่', () => {
    expect(cellFill({ color: '#3b82f6' }, 'X')).toBe('#3b82f6')
    expect(cellFill({ color: 'gray' }, null)).toBe('#9ca3af')
    expect(cellFill({ color: '200' }, null)).toBe(hslToHex(200, 70, 72))
  })

  it('สีตัวอักษรตัดกับพื้น', () => {
    expect(textOn('#ffffff')).toBe('#111827')
    expect(textOn('#1f2937')).toBe('#ffffff')
    expect(textOn('#fef08a')).toBe('#111827')
  })

  it('hslToHex / lighten', () => {
    expect(hslToHex(0, 100, 50)).toBe('#ff0000')
    expect(lighten('#000000', 0.5)).toBe('#808080')
  })

  it('นำเข้าไฟล์ผัง: รับ hex และ n (ไม่มีสี)', () => {
    const data = { cfg: { A: { cols: 2, lv: 2 } }, colors: { 'A-01-1': '#EF4444', 'A-02-1': 'n', 'A-01-2': 'bad' } }
    const result = planLegacyImport(data, [], [{ code: 'A', name: '', cols: 2, levels: 2, gapAfter: [], sortOrder: 1 }])
    const colors = Object.fromEntries(result.cells.map((c) => [`${c.zoneCode}-0${c.col}-${c.level}`, c.color]))
    expect(colors).toEqual({ 'A-01-1': '#ef4444', 'A-02-1': 'none' })
  })
})
