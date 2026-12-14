import { useEffect, useMemo, useRef, useState } from 'react'
import { COLOR_MODE, COLOR_MODES, cellColors } from '../../lib/shelfAnalytics.js'
import { placementsByCell } from '../../lib/shelf.js'
import { FLOOR_STEP, floorPlan, moveZone, overlappingZones } from '../../lib/shelf3d.js'
import { WarehouseScene, webglAvailable } from './scene.js'

const isDark = () => document.documentElement.dataset.theme === 'dark'

const MOVES = [
  { label: '←', title: 'เลื่อนไปทางซ้าย', delta: { dx: -FLOOR_STEP } },
  { label: '→', title: 'เลื่อนไปทางขวา', delta: { dx: FLOOR_STEP } },
  { label: '↑', title: 'เลื่อนขึ้น (ในมุมบน)', delta: { dz: -FLOOR_STEP } },
  { label: '↓', title: 'เลื่อนลง (ในมุมบน)', delta: { dz: FLOOR_STEP } },
  { label: '⟲', title: 'หมุนทวนเข็ม 90°', delta: { turn: 90 } },
  { label: '⟳', title: 'หมุนตามเข็ม 90°', delta: { turn: -90 } },
]

// เครื่องมือจัดวางโซนบนพื้นโกดัง (โหมดแก้ผัง)
function FloorTools({ zone, placement, busy, onSaveZone }) {
  const move = (delta) => onSaveZone({ ...zone, ...moveZone(placement, delta) })
  return (
    <div className="toolbar shelf-tools" role="group" aria-label={`ตำแหน่งโซน ${zone.code}`}>
      <span>
        ตำแหน่งโซน <b>{zone.code}</b>
        <span className="dim"> {placement.auto ? '(อัตโนมัติ)' : `x ${placement.x} ม. · y ${placement.z} ม. · ${placement.rotation}°`}</span>
      </span>
      {MOVES.map((m) => (
        <button key={m.title} type="button" className="btn sm" title={m.title} aria-label={m.title} disabled={busy} onClick={() => move(m.delta)}>
          {m.label}
        </button>
      ))}
      <button
        type="button"
        className="btn sm"
        aria-pressed={zone.colsReversed === true}
        title="แถวที่หันหน้าไปอีกทางแต่นับเลขคอลัมน์ตามแปลนเดียวกับแถวอื่น: คอลัมน์ 1 อยู่ทางขวาเมื่อยืนหน้าแร็ค"
        disabled={busy}
        onClick={() => onSaveZone({ ...zone, colsReversed: !zone.colsReversed })}
      >
        นับคอลัมน์จากขวา
      </button>
      {!placement.auto && (
        <button type="button" className="btn sm" disabled={busy} onClick={() => onSaveZone({ ...zone, floorX: null, floorY: null, rotationDeg: 0 })}>
          จัดอัตโนมัติ
        </button>
      )}
    </div>
  )
}

// มุมมองโกดัง 3D: สีตามโหมด คลิกช่อง = onSelect(key) (แผงสินค้าในช่องอยู่ที่หน้าผัง)
export default function Warehouse3DView({
  zones,
  cells,
  features = [],
  placements,
  productMap,
  stats,
  statsError,
  period,
  hits,
  query,
  selectedKey,
  onSelect,
  editing,
  busy,
  activeZoneCode,
  onSaveZone,
  fullscreen = false,
  onToggleFullscreen,
}) {
  const containerRef = useRef(null)
  const sceneRef = useRef(null)
  const onSelectRef = useRef(onSelect)
  const [mode, setMode] = useState(COLOR_MODE.PRODUCT)
  const [supported] = useState(webglAvailable)
  const [hitIndex, setHitIndex] = useState(0)
  const [showFeatures, setShowFeatures] = useState(true)

  const plan = useMemo(() => floorPlan(zones), [zones])
  const colors = useMemo(() => cellColors(mode, { zones, cells, placements, productMap, stats }), [mode, zones, cells, placements, productMap, stats])
  const searching = query.trim() !== ''
  const dimmed = useMemo(() => (searching ? new Set([...colors.keys()].filter((k) => !hits.has(k))) : null), [searching, colors, hits])
  const hitList = useMemo(() => [...hits].sort(), [hits])
  const overlaps = useMemo(() => overlappingZones(zones, plan), [zones, plan])
  const byCell = useMemo(() => placementsByCell(placements), [placements])

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

  useEffect(() => {
    if (!supported) return undefined
    const scene = new WarehouseScene(containerRef.current, { dark: isDark(), onPick: (key) => key && onSelectRef.current(key) })
    sceneRef.current = scene
    const observer = new MutationObserver(() => scene.setTheme(isDark()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      observer.disconnect()
      scene.dispose()
      sceneRef.current = null
    }
  }, [supported])

  useEffect(() => {
    sceneRef.current?.setFeatures(features)
  }, [features])

  useEffect(() => {
    sceneRef.current?.setLayout({ zones, plan, cells })
  }, [zones, plan, cells])

  useEffect(() => {
    sceneRef.current?.setFeaturesVisible(showFeatures)
  }, [showFeatures])

  useEffect(() => {
    sceneRef.current?.applyColors(colors, dimmed)
  }, [colors, dimmed])

  useEffect(() => {
    sceneRef.current?.setDescribe((key) => {
      const list = byCell.get(key) ?? []
      const skus = list.map((p) => productMap.get(p.productId)?.sku).filter(Boolean)
      if (skus.length === 0) return 'ว่าง'
      return skus.length > 2 ? `${skus.slice(0, 2).join(', ')} +${skus.length - 2}` : skus.join(', ')
    })
  }, [byCell, productMap])

  useEffect(() => {
    sceneRef.current?.setSelected(selectedKey)
  }, [selectedKey])

  useEffect(() => {
    sceneRef.current?.highlightZone(editing ? activeZoneCode : null)
  }, [editing, activeZoneCode])

  if (!supported) {
    return <p className="alert">เครื่องหรือเบราว์เซอร์นี้แสดงภาพ 3D ไม่ได้ (ไม่รองรับ WebGL) ใช้ผัง 2D แทน</p>
  }

  const legend = COLOR_MODES.find((m) => m.value === mode)?.legend ?? []
  const activeZone = editing ? zones.find((z) => z.code === activeZoneCode) : null
  const goToHit = () => {
    const next = hitIndex % hitList.length
    setHitIndex(next + 1)
    onSelect(hitList[next])
  }

  return (
    <div className="shelf3d-wrap">
      <div className="toolbar shelf3d-toolbar">
        <div className="view-tabs" role="group" aria-label="ระบายสีตาม">
          {COLOR_MODES.map((m) => (
            <button key={m.value} type="button" className="btn sm" aria-pressed={m.value === mode} onClick={() => setMode(m.value)}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="view-tabs" role="group" aria-label="มุมกล้อง">
          <button type="button" className="btn sm" onClick={() => sceneRef.current?.view('iso')}>
            มุมเอียง
          </button>
          <button type="button" className="btn sm" onClick={() => sceneRef.current?.view('top')}>
            มุมบน
          </button>
          {features.length > 0 && (
            <button
              type="button"
              className="btn sm"
              aria-pressed={showFeatures}
              title="แสดง/ซ่อนทางเดิน ทางเข้า และอาคารอื่นบนพื้น"
              onClick={() => setShowFeatures((v) => !v)}
            >
              ทางเดิน
            </button>
          )}
          {selectedKey && (
            <button type="button" className="btn sm" onClick={() => sceneRef.current?.focusCell(selectedKey)}>
              ไปที่ {selectedKey}
            </button>
          )}
        </div>
        {onToggleFullscreen && (
          <button
            type="button"
            className="btn sm shelf3d-full-btn"
            aria-pressed={fullscreen}
            title={fullscreen ? 'ออกจากเต็มจอ (Esc)' : 'ขยายมุมมอง 3D เต็มจอ'}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? '✕ ออกจากเต็มจอ' : '⛶ เต็มจอ'}
          </button>
        )}
        {searching && (
          <button type="button" className="btn sm" disabled={hitList.length === 0} onClick={goToHit}>
            {hitList.length === 0 ? 'ไม่พบในผัง' : `ไปช่องที่พบ (${(hitIndex % hitList.length) + 1}/${hitList.length})`}
          </button>
        )}
      </div>

      {legend.length > 0 && (
        <div className="shelf3d-legend dim">
          {legend.map((item) => (
            <span key={item.label}>
              <i style={{ background: item.color }} aria-hidden="true" />
              {item.label}
            </span>
          ))}
          {mode === COLOR_MODE.HEAT && <span>· เบิกออก {period} วันล่าสุด</span>}
          {showFeatures && features.some((f) => f.kind === 'path') && (
            <span>
              <i className="shelf3d-path-key" aria-hidden="true" />
              ทางเดิน
            </span>
          )}
        </div>
      )}
      {mode === COLOR_MODE.HEAT && statsError && (
        <p className="alert" role="alert">
          โหลดสถิติการหยิบไม่สำเร็จ: {statsError}
        </p>
      )}

      {activeZone && <FloorTools zone={activeZone} placement={plan.get(activeZone.code)} busy={busy} onSaveZone={onSaveZone} />}
      {editing && !activeZone && <p className="hint">คลิกช่องใดก็ได้ในโซนที่ต้องการย้าย แล้วใช้ปุ่มลูกศร/หมุน (ทีละ {FLOOR_STEP} เมตร)</p>}
      {overlaps.length > 0 && (
        <p className="shelf-warn">
          โซนวางทับกัน: {overlaps.map(([a, b]) => `${a} กับ ${b}`).join(', ')} {editing ? '' : '(กด "แก้ผัง" เพื่อจัดตำแหน่ง)'}
        </p>
      )}

      <div ref={containerRef} className="shelf3d" />
      <p className="hint">
        ลากเพื่อหมุน · สองนิ้ว/ล้อเมาส์เพื่อซูม · คลิกขวาหรือลากสองนิ้วเพื่อเลื่อน · คลิกช่องเพื่อดูสินค้า · แกนมุมซ้ายล่าง:{' '}
        <b className="axis-x">X</b> ไปทางทางเข้า (ตะวันออก) · <b className="axis-y">Y</b> ไปทางแถว A (ใต้) · <b className="axis-z">Z</b> ขึ้นบน
      </p>
    </div>
  )
}
