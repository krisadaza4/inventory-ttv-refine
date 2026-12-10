// ฉากโกดัง 3D (three.js ล้วน) — สร้าง/อัปเดต/ทำลาย ทั้งหมดอยู่ในคลาสนี้ React แค่ส่งข้อมูลเข้ามา
// เรนเดอร์เฉพาะเมื่อมีอะไรเปลี่ยน (หมุนกล้อง, ข้อมูลใหม่, กล้องกำลังบิน) ไม่วนลูปตลอดเวลา จึงไม่กินแบตมือถือ
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { formatCellCode } from '../../lib/shelf.js'
import {
  BAY,
  cellLocalCenter,
  cellWorldCenter,
  columnOffsets,
  frontDirection,
  nextNode,
  pathGraph,
  postOffsets,
  rackBays,
  uprightHeight,
  warehouseBounds,
} from '../../lib/shelf3d.js'

// แร็คแบบ selective pallet rack: เสาตั้งสีน้ำเงิน ค้ำทแยงด้านข้าง คานสีส้ม แผ่นชั้นสีเทา ป้ายรหัสสีขาวบนหัวแร็ค ทางเดินสีเทาอ่อนบนพื้น
const THEME = {
  light: {
    background: '#eef3f0',
    floor: '#e1e8e4',
    grid: '#c6d1cb',
    upright: '#1f6fd1',
    beam: '#f0612d',
    deck: '#d3d9df',
    dim: '#dde4e0',
    zone: '#059669',
    path: '#c3cbd3',
    entrance: '#1f2937',
    block: '#aab3bb',
  },
  dark: {
    background: '#0e1513',
    floor: '#151e1b',
    grid: '#26312d',
    upright: '#2f7be0',
    beam: '#f26a3a',
    deck: '#566170',
    dim: '#1c2622',
    zone: '#10b981',
    path: '#b9c1ca',
    entrance: '#f8fafc',
    block: '#3a4450',
  },
}

// ขนาดชิ้นส่วนตามแบบ Dwg.2.pdf (เมตร): เสา 90 มม. ค้ำ C-40 คาน 125x50 มม.
const CELL_FILL = { w: 0.82, h: 0.7, d: 0.9 }
const EMPTY_HEIGHT = 0.03
const UPRIGHT = 0.09 // หน้าตัดเสาตั้ง
const BRACE = 0.04 // ค้ำทแยง/ค้ำนอน
const BRACE_STEP = 1.1 // ระยะสูงต่อหนึ่งช่วงค้ำทแยง
const BEAM = { h: 0.125, t: 0.05 }
const DECK = 0.03
const SIGN = { w: 0.9, h: 0.32, t: 0.02, rod: 0.025, px: 256, py: 96, perRow: 4 }
const FEATURE = { pathY: 0.01, arrowY: 0.015, blockH: 0.3 }
// โมเดล 3D บนพื้น (public/models/<asset>.glb) โหลดครั้งเดียวต่อไฟล์ แล้ว clone ไปวาง
const modelCache = new Map()
function loadModel(asset) {
  if (!modelCache.has(asset)) {
    const url = `${import.meta.env.BASE_URL}models/${asset}.glb`
    const task = new GLTFLoader().loadAsync(url)
    task.catch(() => modelCache.delete(asset)) // โหลดไม่ได้ (เช่น ออฟไลน์) ลองใหม่ครั้งหน้า
    modelCache.set(asset, task)
  }
  return modelCache.get(asset)
}

// อยู่บนพื้นที่อาคารอื่น (กล่องเตี้ย) = ยกขึ้นไปวางบนกล่อง
const onBlock = (features, cx, cz) => features.some((b) => b.kind === 'block' && cx >= b.x && cx <= b.x + b.w && cz >= b.z && cz <= b.z + b.d)

// คนเดิน (โมเดลที่มีท่าเดิน): ขนาดจริง เดินสุ่มไปตามเส้นกลางทางเดิน ท่าเดินในไฟล์ 1 รอบ = WALK.stride เมตร
const WALK = { speed: 1.2, stride: 1.46, turn: 5, fps: 30 }

const CLICK_SLOP = 6 // px: เลื่อนเมาส์เกินนี้ถือว่าหมุนกล้อง ไม่ใช่คลิก
const FLY_MS = 550

export function webglAvailable() {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')))
  } catch {
    return false
  }
}

const unitBox = () => new THREE.BoxGeometry(1, 1, 1)

// แผ่นสี่เหลี่ยม 1x1 วางราบบนพื้น (แกน x, z)
function floorPlane() {
  const geometry = new THREE.PlaneGeometry(1, 1)
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

// ลูกศร 1x1 วางราบบนพื้น ชี้ไป +x (หมุนรอบแกน y ตาม heading: 90 = ขึ้นในมุมบน)
function floorArrow() {
  const shape = new THREE.Shape()
  shape.moveTo(-0.5, -0.17)
  shape.lineTo(0.08, -0.17)
  shape.lineTo(0.08, -0.5)
  shape.lineTo(0.5, 0)
  shape.lineTo(0.08, 0.5)
  shape.lineTo(0.08, 0.17)
  shape.lineTo(-0.5, 0.17)
  shape.closePath()
  const geometry = new THREE.ShapeGeometry(shape)
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

// ป้ายรหัสอยู่เหนือของชั้นบนสุด (ของสูงเลยหัวเสา) ไม่บังของเวลาดูช่องชั้นบนใกล้ๆ แขวนบนราวป้ายที่ต่อจากหัวเสาตั้ง
function signCenterY(zone, top) {
  const goodsTop = BAY.baseHeight + (zone.levels - 1) * BAY.levelHeight + BAY.levelHeight * CELL_FILL.h
  return Math.max(top, goodsTop) + 0.1 + SIGN.h / 2
}
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

// แกน X Y Z มุมซ้ายล่างแบบ Blender หมุนตามกล้อง (ตรงกับค่า x / y ของตำแหน่งโซนในโหมดแก้ผัง)
// X แดง = +x โลก (ตะวันออก ไปทางทางเข้า) · Y เขียว = +z โลก (ใต้ ไปทางแถว A) · Z น้ำเงิน = ขึ้นบน
const GIZMO = { px: 128, margin: 8 }
function axisGizmo(disposables) {
  const scene = new THREE.Scene()
  const shaft = new THREE.CylinderGeometry(0.05, 0.05, 0.8, 8)
  shaft.translate(0, 0.4, 0)
  disposables.push(shaft)
  const axes = [
    { name: 'X', color: '#e5484d', dir: new THREE.Vector3(1, 0, 0) },
    { name: 'Y', color: '#46a758', dir: new THREE.Vector3(0, 0, 1) },
    { name: 'Z', color: '#3e8ef7', dir: new THREE.Vector3(0, 1, 0) },
  ]
  for (const a of axes) {
    const material = new THREE.MeshBasicMaterial({ color: a.color })
    const line = new THREE.Mesh(shaft, material)
    line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.dir)
    scene.add(line)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = a.color
    ctx.beginPath()
    ctx.arc(32, 32, 30, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 38px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(a.name, 32, 34)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    const spriteMaterial = new THREE.SpriteMaterial({ map: texture, depthTest: false })
    const tip = new THREE.Sprite(spriteMaterial)
    tip.scale.setScalar(0.55)
    tip.position.copy(a.dir).multiplyScalar(1.02)
    scene.add(tip)
    disposables.push(material, texture, spriteMaterial)
  }
  const camera = new THREE.OrthographicCamera(-1.45, 1.45, 1.45, -1.45, 0.1, 10)
  return { scene, camera }
}

function label(className, text) {
  const div = document.createElement('div')
  div.className = className
  div.textContent = text
  return new CSS2DObject(div)
}

export class WarehouseScene {
  constructor(container, { onPick, dark = false } = {}) {
    this.container = container
    this.onPick = onPick
    this.theme = dark ? THEME.dark : THEME.light
    this.zoneGroups = new Map()
    this.cellMeshes = []
    this.features = []
    this.featureGroup = null
    this.walkers = []
    this.walkTimer = 0
    this.lastTick = 0
    this.featuresVisible = true
    this.disposables = []
    this.frame = 0
    this.flight = null
    this.hovered = null
    this.describe = () => ''
    this.fitted = false

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.domElement.className = 'shelf3d-canvas'
    container.appendChild(renderer.domElement)
    this.renderer = renderer

    const labels = new CSS2DRenderer()
    labels.domElement.className = 'shelf3d-labels'
    container.appendChild(labels.domElement)
    this.labels = labels

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500)
    this.camera.position.set(-8, 10, 14)

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8090a0', 1.6))
    const sun = new THREE.DirectionalLight('#ffffff', 1.4)
    sun.position.set(-10, 20, 12)
    this.scene.add(sun)

    this.world = new THREE.Group()
    this.scene.add(this.world)

    this.materials = {
      upright: new THREE.MeshStandardMaterial({ color: this.theme.upright, metalness: 0.35, roughness: 0.5 }),
      beam: new THREE.MeshStandardMaterial({ color: this.theme.beam, metalness: 0.3, roughness: 0.5 }),
      deck: new THREE.MeshStandardMaterial({ color: this.theme.deck, metalness: 0.2, roughness: 0.75 }),
      plate: new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 }),
      cell: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.65 }),
      floor: new THREE.MeshStandardMaterial({ color: this.theme.floor, roughness: 1 }),
      zone: new THREE.MeshBasicMaterial({ color: this.theme.zone, transparent: true, opacity: 0.18, depthWrite: false }),
      select: new THREE.LineBasicMaterial({ color: '#f97316' }),
      path: new THREE.MeshBasicMaterial({ color: this.theme.path }),
      entrance: new THREE.MeshBasicMaterial({ color: this.theme.entrance, side: THREE.DoubleSide }),
      block: new THREE.MeshStandardMaterial({ color: this.theme.block, roughness: 0.9 }),
    }
    this.disposables.push(...Object.values(this.materials))
    this.box = unitBox()
    this.plane = floorPlane()
    this.arrow = floorArrow()
    this.disposables.push(this.box, this.plane, this.arrow)

    this.gizmo = axisGizmo(this.disposables)

    this.selection = new THREE.LineSegments(new THREE.EdgesGeometry(this.box), this.materials.select)
    this.disposables.push(this.selection.geometry)
    this.selection.visible = false
    this.selectionLabel = label('shelf3d-label sel', '')
    this.selection.add(this.selectionLabel)
    this.scene.add(this.selection)

    this.hoverLabel = label('shelf3d-label hover', '')
    this.hoverLabel.visible = false
    this.scene.add(this.hoverLabel)

    this.controls = new OrbitControls(this.camera, labels.domElement)
    this.controls.maxPolarAngle = Math.PI * 0.49
    this.controls.minDistance = 1.5
    this.controls.maxDistance = 160
    this.controls.addEventListener('change', () => this.requestRender())
    this.controls.addEventListener('start', () => {
      this.flight = null
    })

    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2()
    this.down = null
    this.onPointerDown = (e) => {
      this.down = { x: e.clientX, y: e.clientY }
    }
    this.onPointerUp = (e) => {
      if (!this.down) return
      const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y)
      this.down = null
      if (moved <= CLICK_SLOP) this.onPick?.(this.pick(e))
    }
    this.onPointerMove = (e) => {
      if (e.pointerType !== 'mouse' || this.down) return
      this.hoverEvent = e
      if (!this.hoverQueued) {
        this.hoverQueued = true
        requestAnimationFrame(() => {
          this.hoverQueued = false
          this.updateHover(this.hoverEvent)
        })
      }
    }
    this.onPointerLeave = () => this.updateHover(null)
    const el = labels.domElement
    el.addEventListener('pointerdown', this.onPointerDown)
    el.addEventListener('pointerup', this.onPointerUp)
    el.addEventListener('pointermove', this.onPointerMove)
    el.addEventListener('pointerleave', this.onPointerLeave)

    this.buildFloor()
    this.onVisibility = () => this.requestRender() // กลับมาที่แท็บ = คนเดินต่อ
    document.addEventListener('visibilitychange', this.onVisibility)
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
  }

  setTheme(dark) {
    this.theme = dark ? THEME.dark : THEME.light
    this.scene.background = new THREE.Color(this.theme.background)
    this.materials.upright.color.set(this.theme.upright)
    this.materials.beam.color.set(this.theme.beam)
    this.materials.deck.color.set(this.theme.deck)
    this.materials.floor.color.set(this.theme.floor)
    this.materials.zone.color.set(this.theme.zone)
    this.materials.path.color.set(this.theme.path)
    this.materials.entrance.color.set(this.theme.entrance)
    this.materials.block.color.set(this.theme.block)
    if (this.grid) {
      this.grid.material.color.set(this.theme.grid)
    }
    if (this.lastColors) this.applyColors(this.lastColors, this.lastDimmed)
    this.requestRender()
  }

  buildFloor() {
    this.scene.background = new THREE.Color(this.theme.background)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.materials.floor)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.002
    this.disposables.push(floor.geometry)
    this.scene.add(floor)
    this.floor = floor
  }

  // วางพื้นและเส้นตาราง 1 เมตรให้ครอบโกดัง
  fitFloor(bounds) {
    const pad = 4
    const width = Math.ceil(bounds.maxX - bounds.minX + pad * 2)
    const depth = Math.ceil(bounds.maxZ - bounds.minZ + pad * 2)
    const size = Math.max(width, depth)
    const cx = (bounds.minX + bounds.maxX) / 2
    const cz = (bounds.minZ + bounds.maxZ) / 2
    this.floor.scale.set(width, depth, 1)
    this.floor.position.set(cx, -0.002, cz)
    if (this.grid) {
      this.scene.remove(this.grid)
      this.grid.geometry.dispose()
      this.grid.material.dispose()
    }
    this.grid = new THREE.GridHelper(size, size, this.theme.grid, this.theme.grid)
    this.grid.position.set(Math.round(cx), 0, Math.round(cz))
    this.scene.add(this.grid)
  }

  clearZones() {
    for (const group of this.zoneGroups.values()) {
      group.traverse((obj) => {
        if (obj.isInstancedMesh) obj.dispose()
        if (obj.userData?.disposeGeometry) obj.geometry.dispose()
        if (obj.userData?.disposeMaterial) {
          obj.material.map?.dispose()
          obj.material.dispose()
        }
        if (obj.isCSS2DObject) obj.element.remove()
      })
      this.world.remove(group)
    }
    this.zoneGroups.clear()
    this.cellMeshes = []
  }

  // โครงแร็ค + ช่องของทุกโซน (สร้างใหม่เมื่อโครงผังหรือตำแหน่งเปลี่ยน)
  setLayout({ zones, plan, cells }) {
    this.clearZones()
    this.zones = zones
    this.plan = plan
    this.zoneMap = new Map(zones.map((z) => [z.code, z]))
    const removed = new Set(cells.filter((c) => c.removed).map((c) => formatCellCode(c.zoneCode, c.col, c.level)))

    for (const zone of zones) {
      const placement = plan.get(zone.code)
      const group = new THREE.Group()
      group.position.set(placement.x, 0, placement.z)
      group.rotation.y = (placement.rotation * Math.PI) / 180

      const top = uprightHeight(zone)
      group.add(this.buildFrames(zone, top))
      group.add(this.buildBeams(zone, top, removed))
      group.add(...this.buildSigns(zone, top))

      const keys = []
      for (let col = 1; col <= zone.cols; col += 1) {
        for (let level = 1; level <= zone.levels; level += 1) {
          const key = formatCellCode(zone.code, col, level)
          if (!removed.has(key)) keys.push({ key, col, level })
        }
      }
      const cellMesh = new THREE.InstancedMesh(this.box, this.materials.cell, Math.max(1, keys.length))
      cellMesh.count = keys.length
      cellMesh.userData = { keys: keys.map((k) => k.key), slots: keys, zone }
      cellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      group.add(cellMesh)
      this.cellMeshes.push(cellMesh)

      const zoneLabel = label('shelf3d-label zone', zone.name ? `โซน ${zone.code} · ${zone.name}` : `โซน ${zone.code}`)
      zoneLabel.position.set(placement.length / 2, signCenterY(zone, top) + SIGN.h / 2 + 0.55, BAY.depth / 2)
      group.add(zoneLabel)

      const pad = new THREE.Mesh(new THREE.PlaneGeometry(placement.length + 0.6, BAY.depth + 0.6), this.materials.zone)
      pad.geometry.translate(placement.length / 2, -(BAY.depth / 2), 0)
      pad.rotation.x = -Math.PI / 2
      pad.position.y = 0.004
      pad.visible = false
      pad.userData.disposeGeometry = true
      group.add(pad)
      group.userData = { pad, cellMesh }

      this.world.add(group)
      this.zoneGroups.set(zone.code, group)
    }

    const bounds = warehouseBounds(zones, plan, this.features)
    this.bounds = bounds
    this.fitFloor(bounds)
    if (!this.fitted) {
      this.fitted = true
      this.view('iso', { animate: false })
    }
    if (this.lastColors) this.applyColors(this.lastColors, this.lastDimmed)
    this.setSelected(this.selectedKey, { fly: false })
    this.highlightZone(this.highlightedZone)
    this.requestRender()
  }

  // ทางเดิน (แถบสีบนพื้น) ทางเข้า (ลูกศร) อาคาร/พื้นที่อื่น (กล่องเตี้ย) ใช้พิกัดโลกตรงๆ ไม่ขึ้นกับโซน
  setFeatures(features) {
    this.clearFeatures()
    this.features = features
    const group = new THREE.Group()
    group.visible = this.featuresVisible
    const walkGraph = pathGraph(features)
    for (const f of features) {
      const cx = f.x + f.w / 2
      const cz = f.z + f.d / 2
      if (f.kind === 'path') {
        const mesh = new THREE.Mesh(this.plane, this.materials.path)
        mesh.scale.set(f.w, 1, f.d)
        mesh.position.set(cx, FEATURE.pathY, cz)
        group.add(mesh)
      } else if (f.kind === 'entrance') {
        const along = f.headingDeg % 180 === 0
        const mesh = new THREE.Mesh(this.arrow, this.materials.entrance)
        mesh.scale.set(along ? f.w : f.d, 1, along ? f.d : f.w)
        mesh.rotation.y = (f.headingDeg * Math.PI) / 180
        mesh.position.set(cx, FEATURE.arrowY, cz)
        group.add(mesh)
      } else if (f.kind === 'block') {
        const mesh = new THREE.Mesh(this.box, this.materials.block)
        mesh.scale.set(f.w, FEATURE.blockH, f.d)
        mesh.position.set(cx, FEATURE.blockH / 2, cz)
        group.add(mesh)
      } else if (f.kind === 'model' && f.asset) {
        this.placeModel(group, f, cx, cz, onBlock(features, cx, cz) ? FEATURE.blockH : 0, walkGraph)
      } else continue
      if (!f.label) continue
      const tag = label('shelf3d-label feature', f.label)
      if (f.kind === 'entrance') {
        // ป้ายอยู่ท้ายลูกศร (ฝั่งนอก) ไม่บังลูกศร
        const rad = (f.headingDeg * Math.PI) / 180
        const dir = { x: Math.round(Math.cos(rad)), z: -Math.round(Math.sin(rad)) }
        const back = (f.headingDeg % 180 === 0 ? f.w : f.d) / 2 + 0.2
        tag.position.set(cx - dir.x * back, FEATURE.arrowY, cz - dir.z * back)
        tag.center.set(0.5 + dir.x / 2, 0.5 + dir.z / 2)
      } else tag.position.set(cx, FEATURE.blockH + 0.4, cz)
      group.add(tag)
    }
    this.featureGroup = group
    this.world.add(group)
    if (this.zones) {
      this.bounds = warehouseBounds(this.zones, this.plan, features)
      this.fitFloor(this.bounds)
    }
    this.requestRender()
  }

  // ย่อ/ขยายให้ฐานโมเดลพอดีสี่เหลี่ยม (w, d) โดยไม่บิดสัดส่วน ด้านหน้าโมเดล = +z ของไฟล์ (Blender -Y)
  // หมุนให้หันไปทาง headingDeg (0 = ขวา/ตะวันออก ในมุมบน)
  placeModel(group, f, cx, cz, baseY, walkGraph) {
    loadModel(f.asset)
      .then((gltf) => {
        if (this.featureGroup !== group || this.disposed) return
        if (gltf.animations.length && walkGraph.links.length) {
          this.addWalker(group, gltf, cx, cz, walkGraph)
          return
        }
        const model = gltf.scene.clone()
        model.rotation.y = ((f.headingDeg + 90) * Math.PI) / 180
        const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3())
        if (size.x > 0 && size.z > 0) model.scale.setScalar(Math.min(f.w / size.x, f.d / size.z))
        const box = new THREE.Box3().setFromObject(model)
        const center = box.getCenter(new THREE.Vector3())
        model.position.set(cx - center.x, baseY - box.min.y, cz - center.z)
        model.traverse((obj) => {
          if (obj.isMesh) obj.raycast = () => {} // คลิกทะลุไปที่ช่องแร็ค
        })
        group.add(model)
        this.requestRender()
      })
      .catch(() => {})
  }

  // เริ่มที่จุดทางเดินใกล้กรอบที่วางไว้ที่สุด
  addWalker(group, gltf, cx, cz, graph) {
    const model = cloneSkinned(gltf.scene)
    model.traverse((obj) => {
      if (obj.isMesh) obj.raycast = () => {}
    })
    const mixer = new THREE.AnimationMixer(model)
    const action = mixer.clipAction(gltf.animations[0])
    action.timeScale = WALK.speed / WALK.stride
    action.play()
    const dist = (n) => Math.hypot(n.x - cx, n.z - cz)
    const at = graph.nodes.reduce((best, n, i) => (dist(n) < dist(graph.nodes[best]) ? i : best), 0)
    const walker = { model, mixer, graph, from: null, at, to: nextNode(graph, at, null) }
    model.position.set(graph.nodes[at].x, 0, graph.nodes[at].z)
    group.add(model)
    this.walkers.push(walker)
    this.requestRender()
  }

  // เดินไปจุดถัดไป หันตัวนุ่ม ๆ ถึงแล้วสุ่มทางต่อ
  stepWalkers(dt) {
    for (const w of this.walkers) {
      const target = w.graph.nodes[w.to]
      const pos = w.model.position
      let dx = target.x - pos.x
      let dz = target.z - pos.z
      let left = Math.hypot(dx, dz)
      let move = WALK.speed * dt
      while (left <= move) {
        pos.set(target.x, 0, target.z)
        move -= left
        const next = nextNode(w.graph, w.to, w.at)
        w.from = w.at
        w.at = w.to
        w.to = next
        const t = w.graph.nodes[w.to]
        dx = t.x - pos.x
        dz = t.z - pos.z
        left = Math.hypot(dx, dz)
        if (left === 0) break
      }
      if (left > 0) {
        pos.x += (dx / left) * move
        pos.z += (dz / left) * move
        const want = Math.atan2(dx, dz)
        let diff = want - w.model.rotation.y
        diff = Math.atan2(Math.sin(diff), Math.cos(diff))
        w.model.rotation.y += Math.sign(diff) * Math.min(Math.abs(diff), WALK.turn * dt)
      }
      w.mixer.update(dt)
    }
  }

  clearFeatures() {
    for (const w of this.walkers) w.mixer.stopAllAction()
    this.walkers = []
    if (!this.featureGroup) return
    this.featureGroup.traverse((obj) => {
      if (obj.isCSS2DObject) obj.element.remove()
    })
    this.world.remove(this.featureGroup)
    this.featureGroup = null
  }

  setFeaturesVisible(visible) {
    this.featuresVisible = visible
    if (this.featureGroup) this.featureGroup.visible = visible
    this.requestRender()
  }

  // โครงเสาตั้งที่ทุกรอยต่อคอลัมน์: เสาหน้า + เสาหลัง + ค้ำนอนบน/ล่าง + ค้ำทแยงซิกแซ็ก (มองเห็นจากด้านข้างแร็ค)
  buildFrames(zone, top) {
    const posts = postOffsets(zone)
    const z0 = UPRIGHT
    const z1 = BAY.depth - UPRIGHT
    const span = z1 - z0
    const bottom = 0.15
    const ceiling = top - 0.15
    const segments = Math.max(2, Math.round((ceiling - bottom) / BRACE_STEP))
    const rise = (ceiling - bottom) / segments
    const length = Math.hypot(span, rise)
    const angle = Math.atan2(span, rise)
    const mesh = new THREE.InstancedMesh(this.box, this.materials.upright, posts.length * (2 + 2 + segments))
    const m = new THREE.Matrix4()
    const p = new THREE.Vector3()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const axis = new THREE.Vector3(1, 0, 0)
    let i = 0
    const put = () => {
      mesh.setMatrixAt(i, m)
      i += 1
    }
    for (const x of posts) {
      q.identity()
      for (const z of [UPRIGHT / 2, BAY.depth - UPRIGHT / 2]) {
        m.compose(p.set(x, top / 2, z), q, s.set(UPRIGHT, top, UPRIGHT))
        put()
      }
      for (const y of [bottom, ceiling]) {
        m.compose(p.set(x, y, BAY.depth / 2), q, s.set(BRACE, BRACE, span))
        put()
      }
      for (let k = 0; k < segments; k += 1) {
        q.setFromAxisAngle(axis, k % 2 === 0 ? angle : -angle)
        m.compose(p.set(x, bottom + (k + 0.5) * rise, BAY.depth / 2), q, s.set(BRACE, length, BRACE))
        put()
      }
    }
    mesh.computeBoundingSphere()
    return mesh
  }

  // คานหน้า-หลังสีส้ม + แผ่นชั้นสีเทา ใต้ชั้น 2 ขึ้นไป (ชั้น 1 วางบนพื้น) ข้ามชั้นที่ปิดทั้งช่องแร็ค (เช่น ช่องทางรถลอด)
  buildBeams(zone, top, removed) {
    const levels = []
    const bays = rackBays(zone)
    for (const bay of bays) {
      for (let level = 2; level <= zone.levels; level += 1) {
        if (bay.cols.some((col) => !removed.has(formatCellCode(zone.code, col, level)))) levels.push({ bay, level })
      }
    }
    const m = new THREE.Matrix4()
    const p = new THREE.Vector3()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const beams = new THREE.InstancedMesh(this.box, this.materials.beam, Math.max(1, levels.length * 2))
    const decks = new THREE.InstancedMesh(this.box, this.materials.deck, Math.max(1, levels.length))
    beams.count = levels.length * 2
    decks.count = levels.length
    levels.forEach(({ bay, level }, i) => {
      const mid = (bay.start + bay.end) / 2
      const span = bay.end - bay.start
      const y = BAY.baseHeight + (level - 1) * BAY.levelHeight
      ;[BEAM.t / 2, BAY.depth - BEAM.t / 2].forEach((z, k) => {
        m.compose(p.set(mid, y - BEAM.h / 2, z), q, s.set(span, BEAM.h, BEAM.t))
        beams.setMatrixAt(i * 2 + k, m)
      })
      m.compose(p.set(mid, y - DECK / 2, BAY.depth / 2), q, s.set(span, DECK, BAY.depth - BEAM.t))
      decks.setMatrixAt(i, m)
    })
    const group = new THREE.Group()
    for (const mesh of [beams, decks]) {
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
    return group
  }

  // ป้ายรหัสคอลัมน์ (เช่น A-01) บนหัวแร็คด้านหน้า: ตัวอักษรทั้งโซนวาดลงภาพเดียว (atlas) ใช้ mesh เดียวต่อโซน
  buildSigns(zone, top) {
    const bays = columnOffsets(zone)
    const rows = Math.ceil(bays.length / SIGN.perRow)
    const canvas = document.createElement('canvas')
    canvas.width = SIGN.px * SIGN.perRow
    canvas.height = SIGN.py * rows
    const ctx = canvas.getContext('2d')
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = "bold 60px 'Segoe UI', system-ui, sans-serif"

    const positions = []
    const uvs = []
    const index = []
    const m = new THREE.Matrix4()
    const p = new THREE.Vector3()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const plates = new THREE.InstancedMesh(this.box, this.materials.plate, bays.length)
    const cy = signCenterY(zone, top)
    const z = BAY.depth - UPRIGHT / 2 + 0.03
    // ราวป้าย: เสาต่อจากหัวเสาตั้งด้านหน้า + ราวนอนหลังป้าย อยู่เหนือของทั้งหมด ไม่ขวางหน้าช่อง
    const posts = postOffsets(zone)
    const racks = rackBays(zone)
    const rods = new THREE.InstancedMesh(this.box, this.materials.upright, posts.length + racks.length)
    const rodTop = cy + SIGN.h / 2 - 0.04
    const railZ = z - SIGN.t - SIGN.rod / 2
    posts.forEach((x, i) => {
      m.compose(p.set(x, (top + rodTop) / 2, railZ), q, s.set(SIGN.rod * 1.6, rodTop - top, SIGN.rod * 1.6))
      rods.setMatrixAt(i, m)
    })
    racks.forEach((rack, i) => {
      m.compose(p.set((rack.start + rack.end) / 2, cy, railZ), q, s.set(rack.end - rack.start + BAY.gap, SIGN.rod * 1.6, SIGN.rod))
      rods.setMatrixAt(posts.length + i, m)
    })

    bays.forEach((bay, i) => {
      const u = (i % SIGN.perRow) * SIGN.px
      const v = Math.floor(i / SIGN.perRow) * SIGN.py
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(u, v, SIGN.px, SIGN.py)
      ctx.strokeStyle = '#1f2937'
      ctx.lineWidth = 5
      ctx.strokeRect(u + 4, v + 4, SIGN.px - 8, SIGN.py - 8)
      ctx.fillStyle = '#111827'
      ctx.fillText(`${zone.code}-${String(bay.col).padStart(2, '0')}`, u + SIGN.px / 2, v + SIGN.py / 2 + 3, SIGN.px - 24)

      const mid = (bay.start + bay.end) / 2
      m.compose(p.set(mid, cy, z - SIGN.t / 2 - 0.001), q, s.set(SIGN.w + 0.02, SIGN.h + 0.02, SIGN.t))
      plates.setMatrixAt(i, m)

      const x0 = mid - SIGN.w / 2
      const x1 = mid + SIGN.w / 2
      const y0 = cy - SIGN.h / 2
      const y1 = cy + SIGN.h / 2
      const base = positions.length / 3
      positions.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z)
      const u0 = u / canvas.width
      const u1 = (u + SIGN.px) / canvas.width
      const v0 = 1 - (v + SIGN.py) / canvas.height
      const v1 = 1 - v / canvas.height
      uvs.push(u0, v0, u1, v0, u1, v1, u0, v1)
      index.push(base, base + 1, base + 2, base, base + 2, base + 3)
    })

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(index)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy())
    const text = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }))
    text.userData = { disposeGeometry: true, disposeMaterial: true }
    plates.computeBoundingSphere()
    rods.computeBoundingSphere()
    return [plates, rods, text]
  }

  // colors: Map key → { color, filled } (จาก cellColors) dimmed: Set ของช่องที่ไม่ตรงคำค้น
  applyColors(colors, dimmed = null) {
    this.lastColors = colors
    this.lastDimmed = dimmed
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const quaternion = new THREE.Quaternion()
    const color = new THREE.Color()
    const dim = new THREE.Color(this.theme.dim)
    for (const mesh of this.cellMeshes) {
      const { slots, zone } = mesh.userData
      slots.forEach((slot, i) => {
        const info = colors.get(slot.key)
        const base = BAY.baseHeight + (slot.level - 1) * BAY.levelHeight
        const x = cellLocalCenter(zone, slot.col, slot.level).x
        if (info?.filled) {
          const h = BAY.levelHeight * CELL_FILL.h
          matrix.compose(position.set(x, base + h / 2 + 0.005, BAY.depth / 2), quaternion, scale.set(BAY.width * CELL_FILL.w, h, BAY.depth * CELL_FILL.d))
        } else {
          matrix.compose(
            position.set(x, base + EMPTY_HEIGHT / 2 + 0.002, BAY.depth / 2),
            quaternion,
            scale.set(BAY.width * CELL_FILL.w, EMPTY_HEIGHT, BAY.depth * CELL_FILL.d),
          )
        }
        mesh.setMatrixAt(i, matrix)
        color.setStyle(info?.color ?? '#9ca3af')
        if (dimmed?.has(slot.key)) color.lerp(dim, 0.8)
        mesh.setColorAt(i, color)
      })
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.computeBoundingSphere()
      mesh.computeBoundingBox()
    }
    this.requestRender()
  }

  setDescribe(describe) {
    this.describe = describe
  }

  cellCenter(key) {
    const [code, col, level] = key.split('-')
    const zone = this.zoneMap?.get(code)
    const placement = this.plan?.get(code)
    if (!zone || !placement || Number(col) > zone.cols || Number(level) > zone.levels) return null
    return { zone, placement, center: cellWorldCenter(zone, placement, Number(col), Number(level)) }
  }

  setSelected(key, { fly = true } = {}) {
    this.selectedKey = key
    const found = key ? this.cellCenter(key) : null
    if (!found) {
      this.selection.visible = false
      this.requestRender()
      return
    }
    const { placement, center } = found
    const turned = placement.rotation % 180 !== 0
    const w = BAY.width * 0.94
    const d = BAY.depth * 0.96
    this.selection.scale.set(turned ? d : w, BAY.levelHeight * 0.94, turned ? w : d)
    this.selection.position.set(center.x, center.y, center.z)
    this.selection.visible = true
    this.selectionLabel.element.textContent = key
    this.selectionLabel.position.set(0, 0.62, 0)
    if (fly) this.focusCell(key)
    this.requestRender()
  }

  highlightZone(code) {
    this.highlightedZone = code
    for (const [zoneCode, group] of this.zoneGroups) group.userData.pad.visible = zoneCode === code
    this.requestRender()
  }

  // กล้องหน้าช่อง: ยืนกลางทางเดิน (ห่าง 2.5 เมตร ไม่ชนแร็คแถวถัดไป) สูงกว่าช่องเล็กน้อย
  focusCell(key) {
    const found = this.cellCenter(key)
    if (!found) return
    const { center, placement } = found
    const front = frontDirection(placement.rotation)
    const target = new THREE.Vector3(center.x, center.y, center.z)
    const position = new THREE.Vector3(center.x + front.x * 2.5 - front.z * 0.5, center.y + 0.8, center.z + front.z * 2.5 + front.x * 0.5)
    this.flyTo(position, target)
  }

  view(preset, { animate = true } = {}) {
    const b = this.bounds ?? warehouseBounds([], new Map())
    const cx = (b.minX + b.maxX) / 2
    const cz = (b.minZ + b.maxZ) / 2
    // จอแนวตั้ง (มือถือ) ถอยกล้องออกตามสัดส่วนจอ ให้เห็นทั้งโกดัง
    const size = Math.max(b.maxX - b.minX, b.maxZ - b.minZ, 6) * Math.max(1, 1.1 / this.camera.aspect)
    const target = new THREE.Vector3(cx, preset === 'top' ? 0 : b.maxY * 0.3, cz)
    const position =
      preset === 'top' ? new THREE.Vector3(cx, size * 1.35 + 4, cz + 0.01) : new THREE.Vector3(cx - size * 0.35, size * 0.62 + 3, cz + size * 0.85 + 3)
    if (animate) this.flyTo(position, target)
    else {
      this.camera.position.copy(position)
      this.controls.target.copy(target)
      this.controls.update()
      this.requestRender()
    }
  }

  flyTo(position, target) {
    this.flight = {
      start: performance.now(),
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos: position,
      toTarget: target,
    }
    this.requestRender()
  }

  pick(event) {
    const rect = this.labels.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hit = this.raycaster.intersectObjects(this.cellMeshes, false)[0]
    if (!hit || hit.instanceId === undefined) return null
    return hit.object.userData.keys[hit.instanceId] ?? null
  }

  updateHover(event) {
    const key = event ? this.pick(event) : null
    this.labels.domElement.style.cursor = key ? 'pointer' : ''
    if (key === this.hovered) return
    this.hovered = key
    const found = key ? this.cellCenter(key) : null
    if (!found) this.hoverLabel.visible = false
    else {
      const text = this.describe(key)
      this.hoverLabel.element.textContent = text ? `${key} · ${text}` : key
      this.hoverLabel.position.set(found.center.x, found.center.y + BAY.levelHeight * 0.55, found.center.z)
      this.hoverLabel.visible = true
    }
    this.requestRender()
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.container
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.labels.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.requestRender()
  }

  requestRender() {
    if (this.frame || this.disposed) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.render()
    })
  }

  render() {
    if (this.flight) {
      const t = Math.min(1, (performance.now() - this.flight.start) / FLY_MS)
      const k = easeInOut(t)
      this.camera.position.lerpVectors(this.flight.fromPos, this.flight.toPos, k)
      this.controls.target.lerpVectors(this.flight.fromTarget, this.flight.toTarget, k)
      this.controls.update()
      if (t >= 1) this.flight = null
      else this.requestRender()
    }
    this.tickWalkers()
    this.renderer.render(this.scene, this.camera)
    this.labels.render(this.scene, this.camera)
    this.renderGizmo()
  }

  // มีคนเดิน + เปิดทางเดินอยู่ = วาดต่อเนื่อง ~30 fps (ไม่วนเต็มความเร็วจอ เพื่อประหยัดแบต) ซ่อนทางเดิน/สลับแท็บ = หยุด
  tickWalkers() {
    const now = performance.now()
    const active = this.walkers.length > 0 && this.featureGroup?.visible && !document.hidden
    const dt = this.lastTick ? Math.min(0.1, (now - this.lastTick) / 1000) : 0
    this.lastTick = active ? now : 0
    if (!active) return
    if (dt > 0) this.stepWalkers(dt)
    if (!this.walkTimer) {
      this.walkTimer = setTimeout(() => {
        this.walkTimer = 0
        this.requestRender()
      }, 1000 / WALK.fps)
    }
  }

  renderGizmo() {
    const { scene, camera } = this.gizmo
    camera.quaternion.copy(this.camera.quaternion)
    camera.position.set(0, 0, 5).applyQuaternion(this.camera.quaternion)
    const r = this.renderer
    const full = r.getSize(new THREE.Vector2())
    r.autoClear = false
    r.setScissorTest(true)
    r.setViewport(GIZMO.margin, GIZMO.margin, GIZMO.px, GIZMO.px)
    r.setScissor(GIZMO.margin, GIZMO.margin, GIZMO.px, GIZMO.px)
    r.clearDepth()
    r.render(scene, camera)
    r.setScissorTest(false)
    r.setViewport(0, 0, full.x, full.y)
    r.autoClear = true
  }

  dispose() {
    this.disposed = true
    if (this.frame) cancelAnimationFrame(this.frame)
    clearTimeout(this.walkTimer)
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.resizeObserver.disconnect()
    const el = this.labels.domElement
    el.removeEventListener('pointerdown', this.onPointerDown)
    el.removeEventListener('pointerup', this.onPointerUp)
    el.removeEventListener('pointermove', this.onPointerMove)
    el.removeEventListener('pointerleave', this.onPointerLeave)
    this.controls.dispose()
    this.clearZones()
    this.clearFeatures()
    this.scene.traverse((obj) => {
      if (obj.isCSS2DObject) obj.element.remove()
    })
    if (this.grid) {
      this.grid.geometry.dispose()
      this.grid.material.dispose()
    }
    for (const item of this.disposables) item.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
    el.remove()
  }
}
