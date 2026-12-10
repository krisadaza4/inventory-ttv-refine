import { describe, expect, it } from 'vitest'
import {
  BAY,
  cellLocalCenter,
  cellWorldCenter,
  floorPlan,
  frontDirection,
  moveZone,
  nextNode,
  pathGraph,
  overlappingZones,
  columnOffsets,
  postOffsets,
  rackBays,
  uprightHeight,
  rotatePoint,
  warehouseBounds,
  aisleViewReversed,
  zoneFootprint,
  zoneLength,
} from './shelf3d.js'

const zone = (code, extra = {}) => ({ code, cols: 4, levels: 3, gapAfter: [2], floorX: null, floorY: null, rotationDeg: 0, ...extra })
const close = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, Math.round(v * 1000) / 1000]))

describe('ขนาดแร็ค', () => {
  it('ความยาวโซนรวมช่องเว้นระหว่างแร็ค', () => {
    expect(zoneLength(zone('A'))).toBeCloseTo(4 * BAY.width + BAY.gap)
    expect(zoneLength(zone('A', { gapAfter: [] }))).toBeCloseTo(4 * BAY.width)
    expect(zoneLength(zone('A', { gapAfter: [4, 9] }))).toBeCloseTo(4 * BAY.width) // เว้นหลังคอลัมน์สุดท้ายไม่นับ
  })

  it('กึ่งกลางช่องเลื่อนตามช่องเว้น ชั้น 1 อยู่ล่าง', () => {
    const z = zone('A')
    expect(cellLocalCenter(z, 1, 1).x).toBeCloseTo(BAY.width / 2)
    expect(cellLocalCenter(z, 3, 1).x).toBeCloseTo(2.5 * BAY.width + BAY.gap)
    expect(cellLocalCenter(z, 1, 2).y - cellLocalCenter(z, 1, 1).y).toBeCloseTo(BAY.levelHeight)
  })

  it('ช่องเว้นในผัง = เสาตั้ง: คอลัมน์ที่ติดกันอยู่ในช่องแร็คเดียวกัน', () => {
    const round = (x) => Math.round(x * 1000) / 1000
    const w = BAY.width
    const g = BAY.gap
    expect(rackBays(zone('A')).map((b) => b.cols)).toEqual([
      [1, 2],
      [3, 4],
    ])
    expect(columnOffsets(zone('A')).map((c) => round(c.start))).toEqual([0, round(w), round(2 * w + g), round(3 * w + g)])
    expect(postOffsets(zone('A')).map(round)).toEqual([round(-g / 2), round(2 * w + g / 2), round(4 * w + g + g / 2)])
    expect(postOffsets(zone('A', { gapAfter: [] }))).toHaveLength(2)
  })

  it('นับคอลัมน์จากขวา: คอลัมน์ 1 อยู่ปลายขวาของแร็ค ช่องแร็คและเสาตามไปด้วย', () => {
    const round = (x) => Math.round(x * 1000) / 1000
    const normal = zone('A', { gapAfter: [3], cols: 5 })
    const reversed = { ...normal, colsReversed: true }
    const length = zoneLength(normal)
    expect(round(cellLocalCenter(reversed, 1, 1).x)).toBe(round(length - cellLocalCenter(normal, 1, 1).x))
    expect(round(cellLocalCenter(reversed, 5, 1).x)).toBe(round(BAY.width / 2))
    expect(rackBays(reversed).map((b) => [b.cols, round(b.start), round(b.end)])).toEqual([
      [[1, 2, 3], round(length - 3 * BAY.width), round(length)],
      [[4, 5], 0, round(2 * BAY.width)],
    ])
    expect(postOffsets(reversed).map(round)).toEqual([round(-BAY.gap / 2), round(2 * BAY.width + BAY.gap / 2), round(length + BAY.gap / 2)])
  })

  it('ชั้น 1 วางบนพื้น เสาสูงเลยคานบนสุดตามแบบ', () => {
    expect(cellLocalCenter(zone('A'), 1, 1).y).toBeCloseTo(BAY.baseHeight + BAY.levelHeight / 2)
    expect(uprightHeight({ levels: 6 })).toBeCloseTo(BAY.baseHeight + 5 * BAY.levelHeight + BAY.topExtra)
  })
})

describe('แปลนโกดัง', () => {
  it('โซนที่ยังไม่ตั้งตำแหน่งอยู่แถวตามลำดับเสมอ ไม่ขยับตามโซนที่ถูกย้าย', () => {
    const plan = floorPlan([zone('A'), zone('B', { floorX: 3, floorY: 1, rotationDeg: 90 }), zone('C')])
    expect(plan.get('B')).toMatchObject({ x: 3, z: 1, rotation: 90, auto: false })
    expect(plan.get('A')).toMatchObject({ x: 0, z: 0, rotation: 0, auto: true })
    expect(plan.get('C').z).toBeCloseTo(2 * (BAY.depth + BAY.aisle))
  })

  it('หมุนทีละ 90° และกรอบบนพื้นตามการหมุน', () => {
    expect(close(rotatePoint(1, 0, 90))).toEqual({ x: 0, z: -1 })
    expect(close(rotatePoint(1, 0, 180))).toEqual({ x: -1, z: 0 })
    const p = { x: 10, z: 5, rotation: 90, length: 4, depth: 0.6 }
    expect(close(zoneFootprint(p))).toEqual({ minX: 10, maxX: 10.6, minZ: 1, maxZ: 5 })
    expect(close(frontDirection(0))).toEqual({ x: 0, z: 1 })
    expect(close(frontDirection(90))).toEqual({ x: 1, z: 0 })
  })

  it('พิกัดโลกของช่องรวมตำแหน่งและการหมุนของโซน', () => {
    const z = zone('A', { floorX: 2, floorY: 3, rotationDeg: 180 })
    const plan = floorPlan([z])
    const c = cellWorldCenter(z, plan.get('A'), 1, 1)
    expect(c.x).toBeCloseTo(2 - BAY.width / 2)
    expect(c.z).toBeCloseTo(3 - BAY.depth / 2)
  })

  it('หาโซนที่วางทับกัน และกรอบรวม', () => {
    const zones = [zone('A', { floorX: 0, floorY: 0 }), zone('B', { floorX: 1, floorY: 0.3 }), zone('C', { floorX: 0, floorY: 5 })]
    const plan = floorPlan(zones)
    expect(overlappingZones(zones, plan)).toEqual([['A', 'B']])
    const bounds = warehouseBounds(zones, plan)
    expect(bounds.minX).toBe(0)
    expect(bounds.maxZ).toBeCloseTo(5 + BAY.depth)
  })

  it('ผัง 2D แบบยืนในทางเดิน: คอลัมน์ 1 อยู่ขวาเมื่อคนหันหน้าไปทางที่เลขคอลัมน์ลดลงทางขวา', () => {
    // แถวหันหน้าทิศใต้ (หมุน 0) นับจากขวา (เช่น B): คนหันหน้าทิศเหนือ คอลัมน์ 1 ฝั่งตะวันออก = ขวามือ
    expect(aisleViewReversed(zone('B', { floorX: 0, floorY: 12, rotationDeg: 0, colsReversed: true }))).toBe(true)
    // แถวหันหน้าทิศเหนือ (หมุน 180) นับปกติ (เช่น A): คนหันหน้าทิศใต้ คอลัมน์ 1 ฝั่งตะวันออก = ซ้ายมือ
    expect(aisleViewReversed(zone('A', { floorX: 16, floorY: 17, rotationDeg: 180, colsReversed: false }))).toBe(false)
    expect(aisleViewReversed(zone('C', { floorX: 16, floorY: 11, rotationDeg: 180, colsReversed: true }))).toBe(true)
    expect(aisleViewReversed(zone('D', { floorX: 0, floorY: 6, rotationDeg: 90 }))).toBe(false)
    expect(aisleViewReversed(zone('E'))).toBe(false) // ยังไม่ได้วางบนพื้น = เรียงปกติ
  })

  it('กรอบรวมครอบทางเข้า/ทางเดินที่อยู่นอกแร็คด้วย', () => {
    const zones = [zone('A', { floorX: 0, floorY: 0 })]
    const plan = floorPlan(zones)
    const bounds = warehouseBounds(zones, plan, [{ kind: 'entrance', x: 8, z: -2, w: 2, d: 1 }])
    expect(bounds.maxX).toBe(10)
    expect(bounds.minZ).toBe(-2)
    expect(bounds.maxZ).toBeCloseTo(BAY.depth)
  })

  it('ย้าย/หมุนแล้วปัดทีละครึ่งเมตร', () => {
    expect(moveZone({ x: 0.2, z: 1, rotation: 270 }, { dx: 0.5, turn: 90 })).toEqual({ floorX: 0.5, floorY: 1, rotationDeg: 0 })
    expect(moveZone({ x: 0, z: 0, rotation: 0 }, { dz: -0.5, turn: -90 })).toEqual({ floorX: 0, floorY: -0.5, rotationDeg: 270 })
  })
})

describe('เส้นทางเดินของคน', () => {
  const path = (x, z, w, d) => ({ kind: 'path', x, z, w, d })

  it('ทางเดินรูปตัว T มีจุดตัดและปลาย 3 ด้าน', () => {
    const graph = pathGraph([path(0, 0, 10, 1.2), path(4.4, 0, 1.2, 8), { kind: 'block', x: 0, z: 0, w: 1, d: 1 }])
    expect(graph.nodes).toEqual([
      { x: 0, z: 0.6 },
      { x: 5, z: 0.6 },
      { x: 10, z: 0.6 },
      { x: 5, z: 8 },
    ])
    expect(graph.links).toEqual([
      [0, 1],
      [1, 2],
      [1, 3],
    ])
  })

  it('ปลายทางเดินที่ยื่นเลยจุดตัดไม่ถึงครึ่งความกว้าง รวมเป็นจุดเดียวกับจุดตัด', () => {
    const graph = pathGraph([path(0, 2, 10, 1.2), path(9, 2, 1.2, 6)])
    expect(graph.nodes).toEqual([
      { x: 0, z: 2.6 },
      { x: 9.6, z: 2.6 },
      { x: 9.6, z: 8 },
    ])
    expect(graph.links).toEqual([
      [0, 1],
      [1, 2],
    ])
  })

  it('ไม่มีทางเดิน = ไม่มีเส้นทาง', () => {
    expect(pathGraph([])).toEqual({ nodes: [], links: [] })
  })

  it('สุ่มทางถัดไปโดยไม่ย้อนกลับ ยกเว้นทางตัน', () => {
    const graph = { nodes: [], links: [[0, 1], [1, 2], [1, 3]] }
    expect(nextNode(graph, 1, 0, 0)).toBe(2)
    expect(nextNode(graph, 1, 0, 0.99)).toBe(3)
    expect(nextNode(graph, 2, 1, 0.5)).toBe(1)
    expect(nextNode(graph, 5, null, 0.5)).toBe(5)
  })
})
