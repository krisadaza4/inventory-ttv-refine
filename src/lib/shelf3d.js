// เรขาคณิตของโกดัง 3D (หน่วยเมตร) — ฟังก์ชันล้วน ไม่พึ่ง three.js จึงทดสอบได้
// แต่ละโซน = แร็คหนึ่งแถว ยาวตามแกน x ของโซนเอง (คอลัมน์ 1 อยู่ซ้าย) ด้านหน้าหันไปทาง +z ชั้น 1 อยู่ล่างสุด (วางบนพื้น)
// ตำแหน่งบนพื้น (floor_x, floor_y) = มุมซ้ายหลังของโซน หมุนได้ทีละ 90° รอบมุมนั้น
// ขนาดอ้างอิงจากแบบ Selective Pallet Rack (shelf-stock/Dwg.2.pdf): ช่องแร็คกว้าง 2,700 มม. วาง 2 พาเลท
// เสาตั้ง 90 มม. ลึก 1,000 มม. ชั้นละ 2,000 มม. ชั้น 1 วางบนพื้น เสาสูงเลยคานบนสุด 1,000 มม. ทางเดิน 3,300 มม.
// คอลัมน์ในผัง = ตำแหน่งพาเลทหนึ่งตำแหน่ง ปุ่ม "เว้น" ในผัง 2D = ตำแหน่งเสาตั้งระหว่างช่องแร็ค
// colsReversed: นับคอลัมน์จากขวาเมื่อยืนหน้าแร็ค (แถวที่หันหน้าไปอีกทาง แต่นับเลขตามแปลนเดียวกับแถวอื่น)

export const BAY = {
  width: 1.35, // ความกว้างต่อคอลัมน์ (ตำแหน่งพาเลท) = 2,700 / 2
  depth: 1.0, // ความลึกแร็ค (เสาหน้าถึงเสาหลัง)
  levelHeight: 2.0, // ความสูงต่อชั้น (คานถึงคาน)
  baseHeight: 0, // ชั้น 1 วางบนพื้น
  gap: 0.09, // เสาตั้งระหว่างช่องแร็ค (ปุ่ม เว้น/ติด ในผัง 2D)
  topExtra: 1.0, // เสาตั้งสูงเลยคานบนสุด
  aisle: 3.3, // ทางเดินระหว่างแถวเมื่อจัดอัตโนมัติ
}

export const ROTATIONS = [0, 90, 180, 270]
export const FLOOR_STEP = 0.5

export function zoneLength(zone) {
  const gaps = (zone.gapAfter ?? []).filter((g) => g >= 1 && g < zone.cols).length
  return zone.cols * BAY.width + gaps * BAY.gap
}

// ความสูงของพื้นที่วางของ (ถึงหลังพาเลทชั้นบนสุด)
export const zoneHeight = (zone) => BAY.baseHeight + zone.levels * BAY.levelHeight

// ความสูงเสาตั้ง = คานบนสุด (ใต้ชั้นบนสุด) + ส่วนเลยขึ้นไป
export const uprightHeight = (zone) => BAY.baseHeight + Math.max(0, zone.levels - 1) * BAY.levelHeight + BAY.topExtra

// ช่วงของแต่ละคอลัมน์ตามแกน x ของโซน [{ col, start, end }] เรียงตามเลขคอลัมน์
export function columnOffsets(zone) {
  const gaps = new Set(zone.gapAfter ?? [])
  const columns = []
  let x = 0
  for (let col = 1; col <= zone.cols; col += 1) {
    columns.push({ col, start: x, end: x + BAY.width })
    x += BAY.width
    if (gaps.has(col) && col < zone.cols) x += BAY.gap
  }
  if (!zone.colsReversed) return columns
  return columns.map((c) => ({ col: c.col, start: x - c.end, end: x - c.start }))
}

// ช่องแร็ค (bay) = กลุ่มคอลัมน์ที่อยู่ระหว่างเสาตั้งสองต้น [{ start, end, cols: [1, 2] }]
export function rackBays(zone) {
  const gaps = new Set(zone.gapAfter ?? [])
  const bays = []
  let current = null
  for (const column of columnOffsets(zone)) {
    if (!current) {
      current = { start: column.start, end: column.end, cols: [] }
      bays.push(current)
    }
    current.start = Math.min(current.start, column.start)
    current.end = Math.max(current.end, column.end)
    current.cols.push(column.col)
    if (gaps.has(column.col)) current = null
  }
  return bays
}

// จุดกึ่งกลางช่องในพิกัดของโซน
export function cellLocalCenter(zone, col, level) {
  const column = columnOffsets(zone)[col - 1] ?? { start: (col - 1) * BAY.width }
  return {
    x: column.start + BAY.width / 2,
    y: BAY.baseHeight + (level - 1) * BAY.levelHeight + BAY.levelHeight / 2,
    z: BAY.depth / 2,
  }
}

// กึ่งกลางเสาตั้ง: หัวท้ายของทุกช่องแร็ค ช่องที่ติดกันใช้เสาร่วมกัน (เสาอยู่ในช่องเว้นพอดี)
export function postOffsets(zone) {
  const xs = []
  for (const bay of [...rackBays(zone)].sort((a, b) => a.start - b.start)) {
    const left = bay.start - BAY.gap / 2
    if (!xs.length || Math.abs(xs[xs.length - 1] - left) > 1e-9) xs.push(left)
    xs.push(bay.end + BAY.gap / 2)
  }
  return xs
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

// ผัง 2D แบบยืนในทางเดินหันหน้าเข้าแร็ค: true = คอลัมน์ 1 อยู่ทางขวาของคนที่ยืนดู (เรียงคอลัมน์จากมากไปน้อย ซ้าย → ขวา)
// คิดจากตำแหน่งโซนบนพื้น: คนหันหน้าสวนทิศด้านหน้าแร็ค มือขวาของคนที่หันไปทาง (fx, fz) ในมุมบนคือ (-fz, fx)
export function aisleViewReversed(zone) {
  const pinned = zone.floorX !== null && zone.floorX !== undefined && zone.floorY !== null && zone.floorY !== undefined
  const rotation = pinned ? zone.rotationDeg : 0
  const axis = rotatePoint(zone.colsReversed ? -1 : 1, 0, rotation) // ทิศจากคอลัมน์ 1 ไปคอลัมน์สุดท้าย
  const front = frontDirection(rotation)
  const right = { x: front.z, z: -front.x }
  return axis.x * right.x + axis.z * right.z < 0
}

// กรอบรวมของทั้งโกดัง (โซน + ทางเดิน/ทางเข้า/อาคารอื่น) สำหรับตั้งกล้องและพื้นให้เห็นครบ
export function warehouseBounds(zones, plan, features = []) {
  if (zones.length === 0) return { minX: -5, maxX: 5, minZ: -5, maxZ: 5, maxY: 3 }
  const boxes = [
    ...zones.map((z) => zoneFootprint(plan.get(z.code))),
    ...features.map((f) => ({ minX: f.x, maxX: f.x + f.w, minZ: f.z, maxZ: f.z + f.d })),
  ]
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

// เส้นทางเดินจากแถบทางเดิน (kind = 'path') แต่ละแถบ = เส้นกลางตามแนวยาว จุดตัด/ปลายที่ใกล้กันรวมเป็นจุดเดียว
// คืน { nodes: [{ x, z }], links: [[i, j], ...] } (links เรียงจุด i < j ไม่ซ้ำ) ใช้ให้คนเดินสุ่มไปตามทางเดิน
export function pathGraph(features, merge = 0.75) {
  const segs = features
    .filter((f) => f.kind === 'path' && f.w > 0 && f.d > 0)
    .map((f) =>
      f.w >= f.d
        ? { horizontal: true, at: f.z + f.d / 2, from: f.x, to: f.x + f.w, half: f.d / 2 }
        : { horizontal: false, at: f.x + f.w / 2, from: f.z, to: f.z + f.d, half: f.w / 2 },
    )
  const nodes = []
  const nodeAt = (x, z) => {
    const found = nodes.findIndex((n) => Math.hypot(n.x - x, n.z - z) <= merge)
    if (found >= 0) return found
    nodes.push({ x, z })
    return nodes.length - 1
  }
  const stops = segs.map((s) => [s.from, s.to])
  for (let i = 0; i < segs.length; i += 1) {
    for (let j = 0; j < segs.length; j += 1) {
      const h = segs[i]
      const v = segs[j]
      if (!h.horizontal || v.horizontal) continue
      if (v.at < h.from - v.half || v.at > h.to + v.half || h.at < v.from - h.half || h.at > v.to + h.half) continue
      stops[i].push(Math.min(h.to, Math.max(h.from, v.at)))
      stops[j].push(Math.min(v.to, Math.max(v.from, h.at)))
    }
  }
  const links = new Set()
  segs.forEach((s, i) => {
    const ids = [...new Set(stops[i])]
      .sort((a, b) => a - b)
      .map((t) => (s.horizontal ? nodeAt(t, s.at) : nodeAt(s.at, t)))
    for (let k = 1; k < ids.length; k += 1) {
      const [a, b] = [ids[k - 1], ids[k]].sort((p, q) => p - q)
      if (a !== b) links.add(`${a}-${b}`)
    }
  })
  return { nodes, links: [...links].map((key) => key.split('-').map(Number)) }
}

// จุดถัดไปแบบสุ่ม ไม่ย้อนกลับทางเดิมถ้ามีทางอื่น (rand = 0..1 ส่งเข้ามาเพื่อทดสอบได้)
export function nextNode(graph, at, from, rand = Math.random()) {
  const next = graph.links.filter(([a, b]) => a === at || b === at).map(([a, b]) => (a === at ? b : a))
  if (!next.length) return at
  const forward = next.length > 1 ? next.filter((n) => n !== from) : next
  return forward[Math.min(forward.length - 1, Math.floor(rand * forward.length))]
}
