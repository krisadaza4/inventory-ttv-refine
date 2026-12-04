import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { toIsoDate } from '../lib/dateFormat.js'
import { PAGE } from '../lib/menu.js'
import { canEditShelf, canPlaceProducts } from '../lib/roles.js'
import {
  DEFAULT_ZONE,
  cellKey,
  cellsByKey,
  defaultGaps,
  formatCellCode,
  isInsideZone,
  matchingCells,
  nextZoneCode,
  parseCellCode,
  placedQuantity,
  placementsByCell,
  placementsByProduct,
  pushUndo,
  summarizeShelf,
  toggleGap,
  zoneUsage,
} from '../lib/shelf.js'
import { aisleViewReversed } from '../lib/shelf3d.js'
import { statsByProduct } from '../lib/shelfAnalytics.js'
import { shelfPlanFileName, shelfPlanHtml, shelfPlanSnapshot } from '../lib/shelfPlanFile.js'
import { exportFileName, shelfSheet } from '../lib/spreadsheet.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import ExportButton from './ExportButton.jsx'
import PageHead from './PageHead.jsx'
import ShelfAnalytics from './ShelfAnalytics.jsx'
import ShelfCellPanel from './ShelfCellPanel.jsx'
import ShelfGrid from './ShelfGrid.jsx'
import ShelfImportDialog from './ShelfImportDialog.jsx'
import ShelfPrintBar from './ShelfPrintBar.jsx'
import ShelfSummary from './ShelfSummary.jsx'
import ShelfZoneTools from './ShelfZoneTools.jsx'

const SUMMARY = '__summary__'
const VIEW = { MAP: 'map', THREE_D: '3d', ANALYTICS: 'analytics' }
const VIEWS = [
  { value: VIEW.MAP, label: 'ผัง 2D' },
  { value: VIEW.THREE_D, label: '3D' },
  { value: VIEW.ANALYTICS, label: 'วิเคราะห์' },
]
const DEFAULT_PERIOD = 90
const DAY_MS = 24 * 60 * 60 * 1000

// three.js โหลดเฉพาะเมื่อเปิดมุมมอง 3D
const Warehouse3DView = lazy(() => import('./shelf3d/Warehouse3DView.jsx'))

// หน้าผังชั้นวาง: ดูได้ทุกบทบาท วางสินค้าได้ตาม canPlaceProducts แก้โครงผังได้ตาม canEditShelf
// placements โหลดที่ App (ใช้ร่วมกับบรรทัด "ที่เก็บ" ในตารางสินค้า) focus = { zoneCode, col, level, seq } จากการกดรหัสช่องที่หน้าอื่น
// (หน้านี้สร้างใหม่ทุกครั้งที่เปิด จึงใช้ focus เป็นค่าเริ่มต้นได้เลย)
export default function ShelfMapPage({ allProducts, imageUrls, role, repository, placements, placementsError, onPlacementsChanged, focus }) {
  const [layout, setLayout] = useState({ zones: [], cells: [] })
  const [layoutState, setLayoutState] = useState('loading')
  const [layoutError, setLayoutError] = useState(null)
  const [floorFeatures, setFloorFeatures] = useState([])
  const [attempt, setAttempt] = useState(0)
  const [zoneCode, setZoneCode] = useState(focus?.zoneCode ?? null)
  const [selectedKey, setSelectedKey] = useState(focus ? formatCellCode(focus.zoneCode, focus.col, focus.level) : null)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [importOpen, setImportOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  // ค่าโซนก่อนแก้แต่ละครั้ง (ตำแหน่ง/หมุน/นับคอลัมน์/ทางเดิน/ชื่อ) สำหรับปุ่มย้อนกลับและ Ctrl+Z ล่าสุดอยู่ท้าย
  const [undoStack, setUndoStack] = useState([])
  const [view, setView] = useState(VIEW.MAP)
  // เต็มจอ (มุมมอง 3D + แผงสินค้าในช่อง): ใช้ Fullscreen API ถ้ามี ไม่มี (เช่น iPhone) ขยายเต็มหน้าด้วย CSS แทน
  const fullscreenRef = useRef(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [period, setPeriod] = useState(DEFAULT_PERIOD)
  // สถิติการเบิก: โหลดเมื่อเปิด 3D/วิเคราะห์ เก็บพร้อม key (ช่วงวัน) ถ้า key ไม่ตรงกับที่ต้องการ = กำลังโหลด
  const [statsResult, setStatsResult] = useState({
    key: null,
    stats: [],
    error: null,
  })

  const canEdit = canEditShelf(role)
  const canPlace = canPlaceProducts(role)
  const needStats = view !== VIEW.MAP
  const statsKey = needStats ? String(period) : null

  useEffect(() => {
    if (!statsKey) return undefined
    let active = true
    const from = toIsoDate(new Date(Date.now() - Number(statsKey) * DAY_MS))
    repository.movementStats(from).then(({ stats, error }) => {
      if (active) setStatsResult({ key: statsKey, stats, error })
    })
    return () => {
      active = false
    }
  }, [repository, statsKey])

  // ออกจากเต็มจอเมื่อเบราว์เซอร์ออกเอง (กด Esc/ปุ่มย้อนกลับ) หรือกด Esc ในโหมดเต็มหน้า (ไม่ปิดถ้า Esc ใช้ปิดหน้าต่างยืนยัน)
  useEffect(() => {
    if (!fullscreen) return undefined
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape' && !document.fullscreenElement && !document.querySelector('dialog[open]')) setFullscreen(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('keydown', onKey)
    }
  }, [fullscreen])

  const statsReady = statsKey !== null && statsResult.key === statsKey
  const statsMap = useMemo(() => statsByProduct(statsResult.stats), [statsResult.stats])

  useEffect(() => {
    let active = true
    repository.listShelfLayout().then(({ zones, cells, error }) => {
      if (!active) return
      if (error) {
        setLayoutError(error)
        setLayoutState('error')
        return
      }
      setLayout({ zones, cells })
      setLayoutError(null)
      setLayoutState('ready')
    })
    // ทางเดินบนพื้นเป็นส่วนเสริมของภาพ 3D โหลดไม่ได้ (เช่น ยังไม่รัน migration_shelf_floor.sql) ก็แสดงผังต่อได้
    repository.listFloorFeatures().then(({ features }) => {
      if (active) setFloorFeatures(features)
    })
    return () => {
      active = false
    }
  }, [repository, attempt])

  const productMap = useMemo(() => new Map(allProducts.map((p) => [p.id, p])), [allProducts])
  const activeProducts = useMemo(() => allProducts.filter((p) => p.active), [allProducts])
  const byCell = useMemo(() => placementsByCell(placements), [placements])
  const totals = useMemo(() => {
    const map = new Map()
    for (const [productId, list] of placementsByProduct(placements)) map.set(productId, placedQuantity(list))
    return map
  }, [placements])
  const cellMap = useMemo(() => cellsByKey(layout.cells), [layout.cells])
  const hits = useMemo(() => matchingCells(allProducts, placements, query), [allProducts, placements, query])

  const zones = layout.zones
  const currentCode = zoneCode === SUMMARY ? SUMMARY : (zones.find((z) => z.code === zoneCode)?.code ?? zones[0]?.code ?? null)
  const zone = zones.find((z) => z.code === currentCode) ?? null
  const selected = selectedKey ? parseCellCode(selectedKey) : null
  const selectedInZone = zone && selected && selected.zoneCode === zone.code && isInsideZone(zone, selected.col, selected.level)

  const hitsByZone = new Map()
  for (const key of hits) {
    const code = key.split('-')[0]
    hitsByZone.set(code, (hitsByZone.get(code) ?? 0) + 1)
  }

  const reloadLayout = () => setAttempt((n) => n + 1)

  // ทำรายการแล้วโหลดข้อมูลที่เกี่ยวข้องใหม่ คืน true เมื่อสำเร็จ
  const act = async (task, { message, layout: reloadZones = false, placements: reloadPlacements = false } = {}) => {
    setBusy(true)
    setActionError(null)
    setNotice(null)
    const { error } = await task()
    setBusy(false)
    if (error) {
      setActionError(error)
      return false
    }
    if (message) setNotice(message)
    if (reloadZones) reloadLayout()
    if (reloadPlacements) onPlacementsChanged()
    return true
  }

  const ask = (request) =>
    new Promise((resolve) => {
      setConfirm({ ...request, resolve })
    })

  const openCell = (cell) => {
    setZoneCode(cell.zoneCode)
    setSelectedKey(formatCellCode(cell.zoneCode, cell.col, cell.level))
  }

  const changeZone = (code) => {
    setZoneCode(code)
    setNotice(null)
    setActionError(null)
  }

  // --- สินค้าในช่อง ---
  const addPlacement = async (product, qty, done) => {
    const ok = await act(
      () =>
        repository.addPlacement({
          productId: product.id,
          zoneCode: zone.code,
          col: selected.col,
          level: selected.level,
          qty,
        }),
      {
        message: `วาง ${product.sku} ที่ ${selectedKey} แล้ว`,
        placements: true,
      },
    )
    if (ok) done()
  }

  const saveQty = (placement, qty) =>
    act(() => repository.updatePlacement({ ...placement, qty }), {
      message: `บันทึกจำนวนที่ ${cellKey(placement)} แล้ว`,
      placements: true,
    })

  const movePlacement = async (placement, targetText, done) => {
    const target = parseCellCode(targetText)
    const targetZone = zones.find((z) => z.code === target?.zoneCode)
    if (!target || !isInsideZone(targetZone, target.col, target.level)) {
      setActionError(`ไม่มีช่อง ${targetText.trim().toUpperCase()} ในผัง`)
      return
    }
    const ok = await act(() => repository.updatePlacement({ ...placement, ...target }), {
      message: `ย้ายไป ${formatCellCode(target.zoneCode, target.col, target.level)} แล้ว`,
      placements: true,
    })
    if (ok) {
      done()
      openCell(target)
    }
  }

  const removePlacement = async (placement) => {
    const product = productMap.get(placement.productId)
    const yes = await ask({
      title: 'เอาสินค้าออกจากช่อง',
      message: `เอา ${product?.sku ?? 'สินค้า'} ออกจากช่อง ${cellKey(placement)}? (ไม่กระทบยอดคงเหลือ)`,
      confirmLabel: 'เอาออก',
      danger: true,
    })
    if (yes)
      await act(() => repository.removePlacement(placement.id), {
        message: `เอา ${product?.sku ?? 'สินค้า'} ออกจากช่องแล้ว`,
        placements: true,
      })
  }

  // --- โครงผัง ---
  const saveCell = (values) =>
    act(
      () =>
        repository.saveCell({
          zoneCode: zone.code,
          col: selected.col,
          level: selected.level,
          ...values,
        }),
      {
        message: `บันทึกช่อง ${selectedKey} แล้ว`,
        layout: true,
      },
    )

  const saveZone = async (next) => {
    const before = zones.find((z) => z.code === next.code)
    const ok = await act(() => repository.saveZone(next), {
      message: `บันทึกโซน ${next.code} แล้ว`,
      layout: true,
    })
    if (ok && before) setUndoStack((stack) => pushUndo(stack, before))
    return ok
  }

  const undoZone = async () => {
    const before = undoStack.at(-1)
    if (!before || busy) return
    const ok = await act(() => repository.saveZone(before), {
      message: `ย้อนกลับโซน ${before.code} แล้ว`,
      layout: true,
    })
    if (ok) setUndoStack((stack) => stack.slice(0, -1))
  }
  const undoRef = useRef(undoZone)
  useEffect(() => {
    undoRef.current = undoZone
  })

  // Ctrl+Z / ⌘Z ระหว่างแก้ผัง (ไม่แย่งตอนพิมพ์ในช่องกรอก)
  useEffect(() => {
    if (!editing) return undefined
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      undoRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing])

  const resizeZone = (cols, levels) => act(() => repository.resizeZone(zone.code, cols, levels), { layout: true })

  const deleteZone = async () => {
    const yes = await ask({
      title: `ลบโซน ${zone.code}`,
      message: `ลบโซน ${zone.code} และการตั้งค่าช่องทั้งหมดของโซนนี้? (ต้องไม่มีสินค้าในโซน)`,
      confirmLabel: 'ลบโซน',
      danger: true,
    })
    if (
      yes &&
      (await act(() => repository.deleteZone(zone.code), {
        message: `ลบโซน ${zone.code} แล้ว`,
        layout: true,
      }))
    ) {
      setZoneCode(null)
      setSelectedKey(null)
    }
  }

  const addZone = async () => {
    const code = nextZoneCode(zones)
    if (!code) return
    const ok = await act(
      () =>
        repository.saveZone({
          code,
          name: '',
          cols: DEFAULT_ZONE.cols,
          levels: DEFAULT_ZONE.levels,
          gapAfter: defaultGaps(DEFAULT_ZONE.cols),
          sortOrder: Math.max(0, ...zones.map((z) => z.sortOrder)) + 1,
          isNew: true,
        }),
      { message: `เพิ่มโซน ${code} แล้ว`, layout: true },
    )
    if (ok) setZoneCode(code)
  }

  const messages = (
    <>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {actionError && (
        <p className="alert" role="alert">
          ทำรายการไม่สำเร็จ: {actionError}
        </p>
      )}
    </>
  )

  const toggleFullscreen = () => {
    if (fullscreen) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      setFullscreen(false)
      return
    }
    setFullscreen(true)
    const el = fullscreenRef.current
    if (el?.requestFullscreen && document.fullscreenEnabled) el.requestFullscreen().catch(() => {})
  }

  const cellPanel = selectedInZone && (
    <ShelfCellPanel
      zone={zone}
      cellRef={selected}
      cell={cellMap.get(selectedKey)}
      placements={byCell.get(selectedKey) ?? []}
      productMap={productMap}
      products={activeProducts}
      totals={totals}
      imageUrls={imageUrls}
      canPlace={canPlace}
      editing={editing}
      busy={busy}
      onClose={() => setSelectedKey(null)}
      onAdd={addPlacement}
      onSaveQty={saveQty}
      onMove={movePlacement}
      onRemove={removePlacement}
      onSaveCell={saveCell}
    />
  )

  // ไฟล์ shelf-plan.html จากข้อมูลตอนนี้ (แม่แบบโหลดเมื่อกดเท่านั้น)
  const downloadPlanFile = async () => {
    setActionError(null)
    try {
      const { default: template } = await import('../assets/shelf-plan-template.html?raw')
      const now = new Date()
      const html = shelfPlanHtml(template, shelfPlanSnapshot({ zones, cells: layout.cells, placements, productMap, now }))
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = shelfPlanFileName(toIsoDate(now))
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (thrown) {
      setActionError(`ดาวน์โหลดผังไม่สำเร็จ: ${thrown.message}`)
    }
  }

  const changeView = (next) => {
    setView(next)
    setNotice(null)
    setActionError(null)
  }

  const summaryRows = currentCode === SUMMARY ? summarizeShelf(allProducts, placements, query) : []
  const usage = zone ? zoneUsage(zone, layout.cells, placements) : null
  const loadError = layoutError ?? placementsError

  return (
    <>
      <PageHead
        page={PAGE.SHELF}
        actions={
          layoutState === 'ready' && (
            <div className="head-actions">
              <button
                type="button"
                className="btn"
                title="ไฟล์ shelf-plan.html ของผังตอนนี้ เปิดดูในเบราว์เซอร์ได้โดยไม่ต้องเข้าแอป (ที่แก้ในไฟล์ไม่เข้าแอป)"
                onClick={downloadPlanFile}
              >
                ดาวน์โหลดผัง (.html)
              </button>
              {canEdit && (
                <>
                  <button type="button" className="btn" onClick={() => setImportOpen(true)}>
                    นำเข้าผัง
                  </button>
                  {editing && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy || undoStack.length === 0}
                      title={undoStack.length ? `ย้อนการแก้โซน ${undoStack.at(-1).code} ครั้งล่าสุด (Ctrl+Z) · ย้อนได้อีก ${undoStack.length} ครั้ง` : 'ยังไม่มีการแก้ให้ย้อน'}
                      onClick={undoZone}
                    >
                      ↶ ย้อนกลับ{undoStack.length ? ` (${undoStack.length})` : ''}
                    </button>
                  )}
                  <button type="button" className={editing ? 'btn primary' : 'btn'} aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
                    {editing ? 'เสร็จสิ้นการแก้ผัง' : 'แก้ผัง'}
                  </button>
                </>
              )}
            </div>
          )
        }
      />

      {!fullscreen && messages}

      {layoutState === 'loading' && (
        <p className="empty" role="status">
          กำลังโหลดผัง…
        </p>
      )}
      {loadError && (
        <div className="alert" role="alert">
          โหลดผังไม่สำเร็จ: {loadError}{' '}
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              reloadLayout()
              onPlacementsChanged()
            }}
          >
            ลองใหม่
          </button>
        </div>
      )}

      {layoutState === 'ready' && (
        <div className="panel">
          <div className="toolbar">
            <div className="view-tabs" role="group" aria-label="มุมมอง">
              {VIEWS.map((v) => (
                <button key={v.value} type="button" className="btn sm" aria-pressed={v.value === view} onClick={() => changeView(v.value)}>
                  {v.label}
                </button>
              ))}
            </div>
            {view === VIEW.MAP && (
              <div className="view-tabs toolbar-tabs shelf-tabs" role="group" aria-label="โซน">
                {zones.map((z) => (
                  <button key={z.code} type="button" className="btn sm" aria-pressed={z.code === currentCode} onClick={() => changeZone(z.code)}>
                    โซน {z.code}
                    {hitsByZone.get(z.code) ? <span className="tab-count">{hitsByZone.get(z.code)}</span> : null}
                  </button>
                ))}
                {editing && (
                  <button type="button" className="btn sm" onClick={addZone} disabled={busy}>
                    + เพิ่มโซน
                  </button>
                )}
                <button type="button" className="btn sm" aria-pressed={currentCode === SUMMARY} onClick={() => changeZone(SUMMARY)}>
                  สรุปทั้งหมด
                </button>
              </div>
            )}
            <input
              type="search"
              className="grow"
              placeholder="ค้นหาสินค้าในผัง (ชื่อ / รหัส / บาร์โค้ด)"
              aria-label="ค้นหาสินค้าในผัง"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {view === VIEW.MAP && zone && (
              <button type="button" className="btn" aria-pressed={printOpen} title="พิมพ์ผังของโซนนี้ เลือกช่วงคอลัมน์ได้" onClick={() => setPrintOpen((v) => !v)}>
                พิมพ์
              </button>
            )}
            {view === VIEW.MAP && currentCode === SUMMARY && (
              <ExportButton
                fileName={exportFileName('shelf', toIsoDate(new Date()))}
                sheetName="ผังชั้นวาง"
                disabled={summaryRows.length === 0}
                buildSheet={() => ({
                  sheetData: shelfSheet(summaryRows, cellKey),
                })}
              />
            )}
          </div>

          {view === VIEW.MAP && zones.length === 0 && currentCode !== SUMMARY && <p className="empty">ยังไม่มีโซน{canEdit ? ' กด "แก้ผัง" แล้ว "+ เพิ่มโซน"' : ''}</p>}

          {view === VIEW.MAP && currentCode === SUMMARY && <ShelfSummary rows={summaryRows} cellMap={cellMap} onOpenCell={openCell} />}

          {view === VIEW.MAP && zone && (
            <>
              {editing && (
                <ShelfZoneTools
                  key={`${zone.code}:${zone.name}`}
                  zone={zone}
                  busy={busy}
                  onResize={resizeZone}
                  onSaveZone={saveZone}
                  onDeleteZone={deleteZone}
                />
              )}
              {printOpen && (
                <ShelfPrintBar key={`${zone.code}:${zone.cols}`} zone={zone} cellMap={cellMap} byCell={byCell} productMap={productMap} onClose={() => setPrintOpen(false)} />
              )}
              <div className="shelf-meta dim">
                โซน {zone.code}
                {zone.name && ` · ${zone.name}`} · {zone.cols} คอลัมน์ × {zone.levels} ชั้น · ใช้แล้ว {usage.used}/{usage.total} ช่อง
                {query.trim() && ` · พบ ${hitsByZone.get(zone.code) ?? 0} ช่อง`}
                {' · '}มองจากทางเดินหันหน้าเข้าแร็ค คอลัมน์ 1 อยู่ทาง{aisleViewReversed(zone) ? 'ขวา' : 'ซ้าย'}
              </div>
              <div className={selectedInZone ? 'shelf-layout with-panel' : 'shelf-layout'}>
                <ShelfGrid
                  key={zone.code}
                  zone={zone}
                  cellMap={cellMap}
                  byCell={byCell}
                  productMap={productMap}
                  hits={hits}
                  selectedKey={selectedInZone ? selectedKey : null}
                  editing={editing}
                  onSelect={(key) => setSelectedKey((current) => (current === key ? null : key))}
                  onToggleGap={(col) => saveZone({ ...zone, gapAfter: toggleGap(zone, col) })}
                />
                {cellPanel}
              </div>
              <p className="hint">
                คลิกช่องเพื่อดูสินค้า{canPlace ? ' วาง ย้าย หรือเอาสินค้าออก' : ''} · รหัสช่อง: โซน-คอลัมน์-ชั้น เช่น A-02-6 (ชั้น 1 = ล่างสุด)
                {editing && ' · ปุ่ม เว้น/ติด เหนือคอลัมน์ใช้กำหนดทางเดิน'}
              </p>
            </>
          )}

          {view === VIEW.THREE_D && (
            <div ref={fullscreenRef} className={`shelf-layout${selectedInZone ? ' with-panel' : ''}${fullscreen ? ' is-full' : ''}`}>
              {fullscreen && (notice || actionError) && <div className="shelf-full-messages">{messages}</div>}
              <Suspense
                fallback={
                  <p className="empty" role="status">
                    กำลังโหลดมุมมอง 3D…
                  </p>
                }
              >
                <Warehouse3DView
                  zones={zones}
                  cells={layout.cells}
                  features={floorFeatures}
                  placements={placements}
                  productMap={productMap}
                  stats={statsMap}
                  statsError={statsReady ? statsResult.error : null}
                  period={period}
                  hits={hits}
                  query={query}
                  selectedKey={selectedInZone ? selectedKey : null}
                  onSelect={(key) => openCell(parseCellCode(key))}
                  editing={editing && canEdit}
                  busy={busy}
                  activeZoneCode={zone?.code ?? null}
                  onSaveZone={saveZone}
                  fullscreen={fullscreen}
                  onToggleFullscreen={toggleFullscreen}
                />
              </Suspense>
              {cellPanel}
            </div>
          )}

          {view === VIEW.ANALYTICS && (
            <ShelfAnalytics
              zones={zones}
              cells={layout.cells}
              placements={placements}
              products={activeProducts}
              stats={statsMap}
              statsState={statsReady ? 'ready' : 'loading'}
              statsError={statsReady ? statsResult.error : null}
              period={period}
              onPeriodChange={setPeriod}
              onOpenCell={(cell) => {
                setView(VIEW.THREE_D)
                openCell(cell)
              }}
            />
          )}
        </div>
      )}

      {canEdit && (
        <ShelfImportDialog
          open={importOpen}
          products={activeProducts}
          zones={zones}
          placements={placements}
          repository={repository}
          onClose={() => setImportOpen(false)}
          onImported={(message) => {
            setImportOpen(false)
            setNotice(message)
            reloadLayout()
            onPlacementsChanged()
          }}
        />
      )}

      <ConfirmDialog
        request={confirm}
        onAnswer={(answer) => {
          confirm?.resolve(answer)
          setConfirm(null)
        }}
      />
    </>
  )
}
