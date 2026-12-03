// เรขาคณิตของโกดัง 3D (หน่วยเมตร) — ฟังก์ชันล้วน ไม่พึ่ง three.js จึงทดสอบได้
// แต่ละโซน = แร็คหนึ่งแถว ยาวตามแกน x ของโซนเอง (คอลัมน์ 1 อยู่ซ้าย) ด้านหน้าหันไปทาง +z ชั้น 1 อยู่ล่างสุด
// ตำแหน่งบนพื้น (floor_x, floor_y) = มุมซ้ายหลังของโซน หมุนได้ทีละ 90° รอบมุมนั้น

export const BAY = {
  width: 1.0, // ความกว้างช่อง (ต่อคอลัมน์)
  depth: 0.6, // ความลึกแร็ค
  levelHeight: 0.5, // ความสูงต่อชั้น
  baseHeight: 0.12, // ชั้นล่างสุดยกจากพื้น
  gap: 0.8, // ช่องเว้นระหว่างแร็ค (ปุ่ม เว้น/ติด ในผัง 2D)
  aisle: 2.6, // ทางเดินระหว่างแถวเมื่อจัดอัตโนมัติ
}

export const ROTATIONS = [0, 90, 180, 270]
export const FLOOR_STEP = 0.5

export function zoneLength(zone) {
  const gaps = (zone.gapAfter ?? []).filter((g) => g >= 1 && g < zone.cols).length
  return zone.cols * BAY.width + gaps * BAY.gap
}

export const zoneHeight = (zone) => BAY.baseHeight + zone.levels * BAY.levelHeight

// จุดกึ่งกลางช่องในพิกัดของโซน
export function cellLocalCenter(zone, col, level) {
  const gaps = new Set(zone.gapAfter ?? [])
  let x = 0
  for (let c = 1; c < col; c += 1) {
    x += BAY.width
    if (gaps.has(c)) x += BAY.gap
  }
  return {
    x: x + BAY.width / 2,
    y: BAY.baseHeight + (level - 1) * BAY.levelHeight + BAY.levelHeight / 2,
    z: BAY.depth / 2,
  }
}

// ตำแหน่งเสา: ขอบซ้ายของทุกแร็คที่ติดกัน + ขอบขวาสุดของแต่ละกลุ่ม
export function postOffsets(zone) {
  const gaps = new Set(zone.gapAfter ?? [])
  const xs = []
  let x = 0
  for (let c = 1; c <= zone.cols; c += 1) {
    if (c === 1 || gaps.has(c - 1)) xs.push(x)
    x += BAY.width
    if (c === zone.cols || gaps.has(c)) {
      xs.push(x)
      if (c < zone.cols) x += BAY.gap
    }
  }
  return xs
}

// ช่วงของแร็คที่ติดกัน [{ start, end }] (ใช้วางแผ่นชั้น)
export function rackSpans(zone) {
  const gaps = new Set(zone.gapAfter ?? [])
  const spans = []
  let start = 0
  let x = 0
  for (let c = 1; c <= zone.cols; c += 1) {
    x += BAY.width
    if (c === zone.cols || gaps.has(c)) {
      spans.push({ start, end: x })
      if (c < zone.cols) {
        x += BAY.gap
        start = x
      }
    }
  }
  return spans
}

const normalizeRotation = (deg) => {
  const r = (((Math.round(Number(deg) / 90) * 90) % 360) + 360) % 360
  return ROTATIONS.includes(r) ? r : 0
}

// หมุนจุด (x, z) รอบจุดเริ่มต้น ตามมุม rotation.y ของ three.js
export function rotatePoint(x, z, deg) {
  const rad = (normalizeRotation(deg) * Math.PI) / 180
  const cos = Math.round(Math.cos(rad))
  const sin = Math.round(Math.sin(rad))
  return { x: x * cos + z * sin + 0, z: -x * sin + z * cos + 0 }
}

// กรอบบนพื้น (แกนตรงเสมอเพราะหมุนทีละ 90°)
export function zoneFootprint(placement) {
  const corners = [
    [0, 0],
    [placement.length, 0],
    [0, placement.depth],
    [placement.length, placement.depth],
  ].map(([x, z]) => rotatePoint(x, z, placement.rotation))
  const xs = corners.map((c) => c.x + placement.x)
  const zs = corners.map((c) => c.z + placement.z)
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }
}

// ตำแหน่งทุกโซน: โซนที่ตั้งตำแหน่งแล้วใช้ค่าที่บันทึก ที่เหลือเรียงเป็นแถวขนานตามลำดับโซน
// (แถวที่ n อยู่ที่เดิมเสมอ ย้ายโซนอื่นแล้วโซนอัตโนมัติไม่ขยับตาม)
export function floorPlan(zones) {
  const plan = new Map()
  zones.forEach((zone, index) => {
    const pinned = zone.floorX !== null && zone.floorX !== undefined && zone.floorY !== null && zone.floorY !== undefined
    plan.set(zone.code, {
      x: pinned ? Number(zone.floorX) : 0,
      z: pinned ? Number(zone.floorY) : index * (BAY.depth + BAY.aisle),
      rotation: pinned ? normalizeRotation(zone.rotationDeg) : 0,
      length: zoneLength(zone),
      depth: BAY.depth,
      auto: !pinned,
    })
  })
  return plan
}

// พิกัดโลกของจุดกึ่งกลางช่อง
export function cellWorldCenter(zone, placement, col, level) {
  const local = cellLocalCenter(zone, col, level)
  const p = rotatePoint(local.x, local.z, placement.rotation)
  return { x: placement.x + p.x, y: local.y, z: placement.z + p.z }
}

// ทิศที่ด้านหน้าแร็คหันไป (ใช้วางกล้องหน้าช่อง)
export function frontDirection(rotation) {
  const p = rotatePoint(0, 1, rotation)
  return { x: p.x, z: p.z }
}

// กรอบรวมของทั้งโกดัง สำหรับตั้งกล้องให้เห็นครบ
export function warehouseBounds(zones, plan) {
  if (zones.length === 0) return { minX: -5, maxX: 5, minZ: -5, maxZ: 5, maxY: 3 }
  const boxes = zones.map((z) => zoneFootprint(plan.get(z.code)))
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    minZ: Math.min(...boxes.map((b) => b.minZ)),
    maxZ: Math.max(...boxes.map((b) => b.maxZ)),
    maxY: Math.max(...zones.map(zoneHeight)),
  }
}

// คู่โซนที่วางทับกัน [[A, B], ...]
export function overlappingZones(zones, plan) {
  const pairs = []
  const boxes = zones.map((z) => [z.code, zoneFootprint(plan.get(z.code))])
  const eps = 0.01
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, ba] = boxes[i]
      const [b, bb] = boxes[j]
      if (ba.minX < bb.maxX - eps && bb.minX < ba.maxX - eps && ba.minZ < bb.maxZ - eps && bb.minZ < ba.maxZ - eps) pairs.push([a, b])
    }
  }
  return pairs
}

// ย้าย/หมุนโซน คืนค่าที่จะบันทึก (ปัดเป็นทีละ FLOOR_STEP เมตร)
export function moveZone(placement, { dx = 0, dz = 0, turn = 0 } = {}) {
  const snap = (v) => Math.round(v / FLOOR_STEP) * FLOOR_STEP
  return {
    floorX: snap(placement.x + dx),
    floorY: snap(placement.z + dz),
    rotationDeg: normalizeRotation(placement.rotation + turn),
  }
}
