import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SNAPSHOT_MARKER, shelfPlanFileName, shelfPlanHtml, shelfPlanSnapshot } from './shelfPlanFile.js'

const zones = [
  { code: 'A', cols: 4, levels: 3, gapAfter: [2], floorX: 16, floorY: 17, rotationDeg: 180, colsReversed: false },
  { code: 'B', cols: 3, levels: 2, gapAfter: [], floorX: 0, floorY: 12, rotationDeg: 0, colsReversed: true },
]
const cells = [
  { zoneCode: 'B', col: 1, level: 1, label: '', color: null, removed: true },
  { zoneCode: 'A', col: 2, level: 3, label: 'หน้าประตู', color: 'gray', removed: false },
  { zoneCode: 'A', col: 1, level: 1, label: '', color: '200', removed: false },
  { zoneCode: 'Z', col: 1, level: 1, label: '', color: null, removed: true },
]
const productMap = new Map([
  ['p1', { id: 'p1', sku: 'GP-001', name: 'กาว' }],
  ['p2', { id: 'p2', sku: '', name: 'ไม่มีรหัส' }],
])
const placements = [
  { productId: 'p2', zoneCode: 'A', col: 1, level: 1, qty: null },
  { productId: 'p1', zoneCode: 'A', col: 1, level: 1, qty: 144 },
  { productId: 'gone', zoneCode: 'B', col: 2, level: 2, qty: 3 },
  { productId: 'p1', zoneCode: 'Z', col: 1, level: 1, qty: 1 },
]
const now = new Date('2026-12-04T05:30:00Z')

describe('ดาวน์โหลดผังเป็น shelf-plan.html', () => {
  it('แปลงโซน/ช่อง/สินค้าในแอปเป็นข้อมูลในไฟล์', () => {
    const snap = shelfPlanSnapshot({ zones, cells, placements, productMap, now })
    expect(snap.id).toBe('2026-12-04T05:30:00.000Z')
    expect(snap.date).toBe('4 ธ.ค. 2569 12:30')
    expect(Object.keys(snap.cfg)).toEqual(['A', 'B'])
    expect(snap.cfg.A).toEqual({ cols: 4, lv: 3, grp: 2, off: 0, gaps: [2], removed: {}, mirror: false })
    expect(snap.cfg.B).toMatchObject({ cols: 3, lv: 2, gaps: [], removed: { 'B-01-1': 1 }, mirror: true })
    expect(snap.labels).toEqual({ 'A-02-3': 'หน้าประตู' })
    expect(snap.colors).toEqual({ 'A-02-3': 'g', 'A-01-1': 200 })
    expect(snap.data).toEqual({
      'A-01-1': [
        { name: 'ไม่มีรหัส', qty: null },
        { name: 'GP-001', qty: 144 },
      ],
      'B-02-2': [{ name: 'ไม่พบสินค้า', qty: 3 }],
    })
  })

  it('เติมข้อมูลลงแม่แบบแบบปลอดภัยใน <script>', () => {
    const template = `<script>const SNAP=${SNAPSHOT_MARKER};</script>`
    const html = shelfPlanHtml(template, { data: { x: [{ name: '</script><b>$&', qty: 1 }] } })
    expect(html).not.toContain('</script><b>')
    expect(html).toContain('$&')
    const json = html.slice('<script>const SNAP='.length, -';</script>'.length)
    expect(JSON.parse(json).data.x[0].name).toBe('</script><b>$&')
    expect(() => shelfPlanHtml('<p>no marker</p>', {})).toThrow()
  })

  it('แม่แบบจริงมีตัวแทนข้อมูลจุดเดียว และไม่มีข้อมูลค้าง', () => {
    const template = readFileSync(new URL('../assets/shelf-plan-template.html', import.meta.url), 'utf8')
    expect(template.split(SNAPSHOT_MARKER)).toHaveLength(2)
    expect(template).not.toMatch(/"qty":\d/)
  })

  it('ชื่อไฟล์ตามวันที่', () => {
    expect(shelfPlanFileName('2026-12-04')).toBe('shelf-plan-2026-12-04.html')
  })
})
