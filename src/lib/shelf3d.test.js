import { describe, expect, it } from 'vitest'
import {
  BAY,
  cellLocalCenter,
  cellWorldCenter,
  floorPlan,
  frontDirection,
  moveZone,
  overlappingZones,
  bayOffsets,
  postOffsets,
  rotatePoint,
  warehouseBounds,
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
    expect(cellLocalCenter(z, 1, 1).x).toBeCloseTo(0.5)
    expect(cellLocalCenter(z, 3, 1).x).toBeCloseTo(2 * BAY.width + BAY.gap + 0.5)
    expect(cellLocalCenter(z, 1, 2).y - cellLocalCenter(z, 1, 1).y).toBeCloseTo(BAY.levelHeight)
  })

  it('เสาตั้งอยู่ทุกรอยต่อคอลัมน์ แร็คที่เว้นช่องมีเสาของตัวเอง', () => {
    const round = (x) => Math.round(x * 10) / 10
    expect(postOffsets(zone('A')).map(round)).toEqual([0, 1, 2, 2.8, 3.8, 4.8])
    expect(postOffsets(zone('A', { gapAfter: [] })).map(round)).toEqual([0, 1, 2, 3, 4])
    expect(bayOffsets(zone('A')).map((b) => [b.col, round(b.start), round(b.end)])).toEqual([
      [1, 0, 1],
      [2, 1, 2],
      [3, 2.8, 3.8],
      [4, 3.8, 4.8],
    ])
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
    expect(c.x).toBeCloseTo(2 - 0.5)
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

  it('ย้าย/หมุนแล้วปัดทีละครึ่งเมตร', () => {
    expect(moveZone({ x: 0.2, z: 1, rotation: 270 }, { dx: 0.5, turn: 90 })).toEqual({ floorX: 0.5, floorY: 1, rotationDeg: 0 })
    expect(moveZone({ x: 0, z: 0, rotation: 0 }, { dz: -0.5, turn: -90 })).toEqual({ floorX: 0, floorY: -0.5, rotationDeg: 270 })
  })
})
