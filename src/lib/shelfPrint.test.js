import { describe, expect, it } from 'vitest'
import { printColumnRange, printColumns, shelfPrintHtml } from './shelfPrint.js'

// B: หันหน้าทิศใต้ นับจากขวา → คอลัมน์ 1 อยู่ขวา (เรียงกลับ) · A: คอลัมน์ 1 อยู่ซ้าย
const zoneB = { code: 'B', name: '', cols: 6, levels: 2, gapAfter: [2, 4], floorX: 0, floorY: 12, rotationDeg: 0, colsReversed: true }
const zoneA = { ...zoneB, code: 'A', floorX: 16, floorY: 17, rotationDeg: 180, colsReversed: false }

describe('พิมพ์ผังเฉพาะโซน/คอลัมน์', () => {
  it('ช่วงคอลัมน์: กลับลำดับและตัดขอบให้', () => {
    expect(printColumnRange(zoneB, 5, 2)).toEqual({ from: 2, to: 5 })
    expect(printColumnRange(zoneB, 0, 99)).toEqual({ from: 1, to: 6 })
    expect(printColumnRange(zoneB, '', '')).toEqual({ from: 1, to: 6 })
  })

  it('เรียงคอลัมน์ตามมุมมองทางเดิน พร้อมทางเดินระหว่างคอลัมน์ในช่วงเท่านั้น', () => {
    expect(printColumns(zoneA, 2, 5)).toEqual([
      { col: 2, gapRight: true },
      { col: 3, gapRight: false },
      { col: 4, gapRight: true },
      { col: 5, gapRight: false },
    ])
    expect(printColumns(zoneB, 2, 5).map((c) => c.col)).toEqual([5, 4, 3, 2])
    expect(printColumns(zoneB, 2, 5).map((c) => c.gapRight)).toEqual([true, false, true, false])
  })

  it('ในช่องแสดงสินค้าครบทุกรายการ ชื่อช่อง และช่องที่ปิด', () => {
    const cellMap = new Map([
      ['A-02-1', { zoneCode: 'A', col: 2, level: 1, removed: true }],
      ['A-03-2', { zoneCode: 'A', col: 3, level: 2, label: 'หน้า<ประตู>', color: 'gray' }],
    ])
    const byCell = new Map([
      [
        'A-03-2',
        [
          { productId: 'p1', qty: 1200 },
          { productId: 'p2', qty: null },
        ],
      ],
    ])
    const productMap = new Map([
      ['p1', { sku: 'GP-001' }],
      ['p2', { sku: 'AP<901>' }],
    ])
    const html = shelfPrintHtml({ zone: zoneA, from: 2, to: 3, cellMap, byCell, productMap, now: new Date('2026-12-04T05:30:00Z') })
    expect(html).toContain('ผังชั้นวาง โซน A · คอลัมน์ 2–3')
    expect(html).toContain('<b>= 1,200</b>')
    expect(html).toContain('AP&lt;901&gt;')
    expect(html).toContain('หน้า&lt;ประตู&gt;')
    expect(html).toContain('<td class="gone"><div class="tag">A-02-1</div></td>')
    expect(html).toContain('คอลัมน์ 1 อยู่ทางซ้าย')
    expect(html).toContain('4 ธ.ค. 2569 12:30')
    expect(html).not.toContain('คอลัมน์ 4<')
    expect(html.match(/<th>คอลัมน์/g)).toHaveLength(2)
  })

  it('พิมพ์ทั้งโซนไม่ใส่ช่วงคอลัมน์ในหัวกระดาษ', () => {
    const html = shelfPrintHtml({ zone: zoneB, from: 1, to: 6, cellMap: new Map(), byCell: new Map(), productMap: new Map() })
    expect(html).toContain('<title>ผังชั้นวาง โซน B</title>')
    expect(html).toContain('คอลัมน์ 1 อยู่ทางขวา')
  })
})
