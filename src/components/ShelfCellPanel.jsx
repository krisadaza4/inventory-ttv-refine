import { useEffect, useRef, useState } from 'react'
import { formatQuantity } from '../lib/numberFormat.js'
import { CELL_COLOR_ROWS, NO_COLOR, formatCellCode, parseCellCode, parsePlacementQty } from '../lib/shelf.js'
import { searchProductPicks } from '../lib/stockRules.js'
import ProductThumb from './ProductThumb.jsx'
import PickMore from './PickMore.jsx'

const MAX_PICKS = 8

// แถวสินค้าหนึ่งตัวในช่อง: แก้จำนวน ย้าย เอาออก
function PlacementRow({ placement, product, imageUrl, totalPlaced, canPlace, busy, onSaveQty, onMove, onRemove }) {
  const [qty, setQty] = useState(placement.qty === null ? '' : String(placement.qty))
  const [moving, setMoving] = useState(false)
  const [target, setTarget] = useState('')
  const parsed = parsePlacementQty(qty)
  const changed = parsed !== undefined && parsed !== placement.qty

  const submitQty = (e) => {
    e.preventDefault()
    if (changed) onSaveQty(placement, parsed)
  }

  const submitMove = (e) => {
    e.preventDefault()
    onMove(placement, target, () => {
      setMoving(false)
      setTarget('')
    })
  }

  return (
    <li className="shelf-item">
      <div className="shelf-item-head">
        {imageUrl && <ProductThumb url={imageUrl} name={product?.name ?? ''} size="md" />}
        <div className="shelf-item-text">
          <span className="mono">{product?.sku ?? 'ไม่พบสินค้า'}</span>
          {product && product.name !== product.sku && <span className="sub">{product.name}</span>}
          {product && (
            <span className="sub dim">
              คงเหลือในระบบ {formatQuantity(product.onHand)} {product.unit}
              {totalPlaced !== null && totalPlaced !== product.onHand && (
                <span className="shelf-warn"> · ในผังรวม {formatQuantity(totalPlaced)} ไม่ตรง</span>
              )}
              {!product.active && ' · ปิดใช้งาน'}
            </span>
          )}
        </div>
      </div>

      {canPlace ? (
        <>
          <form className="shelf-item-actions" onSubmit={submitQty}>
            <label className="shelf-qty">
              จำนวนในช่อง
              <input
                inputMode="decimal"
                className="short"
                placeholder="ไม่ระบุ"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                aria-invalid={parsed === undefined}
              />
            </label>
            <button type="submit" className="btn sm" disabled={busy || !changed}>
              บันทึก
            </button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => setMoving((v) => !v)} aria-expanded={moving}>
              ย้าย
            </button>
            <button type="button" className="btn sm btn-cancel" disabled={busy} onClick={() => onRemove(placement)}>
              เอาออก
            </button>
          </form>
          {parsed === undefined && <div className="err">จำนวนต้องเป็นตัวเลข 0 ขึ้นไป ทศนิยมไม่เกิน 2 ตำแหน่ง</div>}
          {moving && (
            <form className="shelf-item-actions" onSubmit={submitMove}>
              <label className="shelf-qty">
                ย้ายไปช่อง
                <input className="short mono" placeholder="เช่น A-02-6" value={target} onChange={(e) => setTarget(e.target.value)} autoFocus />
              </label>
              <button type="submit" className="btn sm primary" disabled={busy || !parseCellCode(target)}>
                ย้าย
              </button>
            </form>
          )}
        </>
      ) : (
        placement.qty !== null && <div className="sub">จำนวนในช่อง {formatQuantity(placement.qty)}</div>
      )}
    </li>
  )
}

// เพิ่มสินค้าลงช่อง: ค้นหาจากระบบ (ไม่พิมพ์ชื่อเอง)
function AddProduct({ products, existingIds, busy, onAdd }) {
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(null)
  const [qty, setQty] = useState('')
  const [expandedQuery, setExpandedQuery] = useState(null)
  const matches = searchProductPicks(products, query).filter((p) => !existingIds.has(p.id))
  const picks = expandedQuery === query ? matches : matches.slice(0, MAX_PICKS)
  const parsed = parsePlacementQty(qty)

  const submit = (e) => {
    e.preventDefault()
    if (!picked || parsed === undefined) return
    onAdd(picked, parsed, () => {
      setPicked(null)
      setQty('')
    })
  }

  return (
    <form className="shelf-add" onSubmit={submit}>
      <div className="stack issue-search">
        <input
          type="search"
          autoComplete="off"
          placeholder="พิมพ์ชื่อ / รหัส / บาร์โค้ด แล้วเลือกสินค้า"
          aria-label="ค้นหาสินค้าที่จะวางในช่องนี้"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim() !== '') {
              e.preventDefault()
              if (picks[0]) {
                setPicked(picks[0])
                setQuery('')
              }
            }
          }}
        />
        {query.trim() !== '' && (
          <ul className="pick-list" aria-label="ผลการค้นหา">
            {picks.length === 0 && <li className="dim pick-empty">ไม่พบสินค้า (หรืออยู่ในช่องนี้แล้ว)</li>}
            {picks.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="pick-item"
                  onClick={() => {
                    setPicked(p)
                    setQuery('')
                  }}
                >
                  <span className="mono">{p.sku}</span>
                  <span className="pick-name">{p.name !== p.sku ? p.name : ''}</span>
                  <span className="dim">
                    {formatQuantity(p.onHand)} {p.unit}
                  </span>
                </button>
              </li>
            ))}
            <PickMore hidden={matches.length - picks.length} onShowAll={() => setExpandedQuery(query)} />
          </ul>
        )}
      </div>
      {picked && (
        <div className="picked-product">
          <span className="mono">{picked.sku}</span>
          {picked.name !== picked.sku && <span>{picked.name}</span>}
          <button type="button" className="btn sm" onClick={() => setPicked(null)} aria-label="ล้างสินค้าที่เลือก">
            ✕
          </button>
        </div>
      )}
      <div className="shelf-item-actions">
        <label className="shelf-qty">
          จำนวน (ไม่ใส่ก็ได้)
          <input inputMode="decimal" className="short" value={qty} onChange={(e) => setQty(e.target.value)} aria-invalid={parsed === undefined} />
        </label>
        <button type="submit" className="btn sm primary" disabled={busy || !picked || parsed === undefined}>
          วางในช่องนี้
        </button>
      </div>
    </form>
  )
}

// ตั้งค่าช่อง (โหมดแก้ผัง): ชื่อช่อง สี ลบ/คืนช่อง
function CellSettings({ code, cell, hasProducts, busy, onSaveCell }) {
  const [label, setLabel] = useState(cell?.label ?? '')
  const color = cell?.color ?? null
  const base = { label: cell?.label ?? '', color, removed: cell?.removed ?? false }
  return (
    <div className="shelf-settings">
      <form
        className="shelf-item-actions"
        onSubmit={(e) => {
          e.preventDefault()
          onSaveCell({ ...base, label: label.trim() === code ? '' : label.trim() })
        }}
      >
        <label className="shelf-qty">
          ชื่อช่อง
          <input maxLength={30} placeholder={code} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <button type="submit" className="btn sm" disabled={busy || label.trim() === (cell?.label ?? '')}>
          บันทึกชื่อ
        </button>
      </form>
      <div className="shelf-colors" role="group" aria-label="สีช่อง">
        <span className="shelf-colors-title">สีช่อง</span>
        <div className="shelf-color-modes">
          <button
            type="button"
            className="btn sm shelf-color-mode"
            title="ช่องที่มีสินค้าได้สีตามรหัสสินค้า ช่องว่างไม่มีสี"
            aria-pressed={!color}
            disabled={busy}
            onClick={() => onSaveCell({ ...base, color: null })}
          >
            <span className="shelf-swatch auto" aria-hidden="true" />
            อัตโนมัติ
          </button>
          <button
            type="button"
            className="btn sm shelf-color-mode"
            title="ไม่ใส่สีพื้น แม้มีสินค้า"
            aria-pressed={color === NO_COLOR}
            disabled={busy}
            onClick={() => onSaveCell({ ...base, color: NO_COLOR })}
          >
            <span className="shelf-swatch none" aria-hidden="true" />
            ไม่มีสี
          </button>
        </div>
        {CELL_COLOR_ROWS.map((row, i) => (
          <div key={i} className="shelf-color-row">
            {row.map((c) => (
              <button
                key={c.value}
                type="button"
                className="shelf-swatch"
                style={{ '--swatch': c.value }}
                title={c.label}
                aria-label={`สี${c.label}`}
                aria-pressed={color === c.value}
                disabled={busy}
                onClick={() => onSaveCell({ ...base, color: c.value })}
              />
            ))}
          </div>
        ))}
      </div>
      <button
        type="button"
        className={cell?.removed ? 'btn sm' : 'btn sm btn-cancel'}
        disabled={busy || (!cell?.removed && hasProducts)}
        title={!cell?.removed && hasProducts ? 'เอาสินค้าออกก่อนจึงลบช่องได้' : undefined}
        onClick={() => onSaveCell({ ...base, removed: !cell?.removed })}
      >
        {cell?.removed ? 'คืนช่องนี้เข้าผัง' : 'ลบช่องนี้ออกจากผัง'}
      </button>
    </div>
  )
}

// แผงรายละเอียดช่องที่เลือก
export default function ShelfCellPanel({
  zone,
  cellRef,
  cell,
  placements,
  productMap,
  products,
  totals,
  imageUrls,
  canPlace,
  editing,
  busy,
  onClose,
  onAdd,
  onSaveQty,
  onMove,
  onRemove,
  onSaveCell,
}) {
  const code = formatCellCode(zone.code, cellRef.col, cellRef.level)
  const existingIds = new Set(placements.map((p) => p.productId))
  const panelRef = useRef(null)

  // จอแคบ: แผงอยู่ใต้ผัง เลื่อนลงมาให้เห็นเมื่อเลือกช่องใหม่
  useEffect(() => {
    if (window.matchMedia('(max-width: 1100px)').matches) panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [code])

  return (
    <aside ref={panelRef} className="panel shelf-panel" aria-label={`ช่อง ${code}`}>
      <div className="panel-head shelf-panel-head">
        <span>
          ช่อง <b className="mono">{code}</b>
          {cell?.label && <span className="dim"> · {cell.label}</span>}
        </span>
        <button type="button" className="btn sm" onClick={onClose} aria-label="ปิดแผงช่อง">
          ✕
        </button>
      </div>
      <div className="panel-body shelf-panel-body">
        <div className="dim">
          โซน {zone.code}
          {zone.name && ` (${zone.name})`} · คอลัมน์ {cellRef.col} · ชั้น {cellRef.level}
          {cellRef.level === 1 ? ' (ล่างสุด)' : ''}
        </div>
        {cell?.removed && <p className="notice">ช่องนี้ถูกลบออกจากผัง{editing ? ' กดคืนช่องด้านล่างเพื่อใช้งาน' : ''}</p>}

        {placements.length === 0 ? (
          <p className="empty">ช่องว่าง</p>
        ) : (
          <ul className="shelf-items">
            {placements.map((p) => (
              <PlacementRow
                key={`${p.id}:${p.qty}`}
                placement={p}
                product={productMap.get(p.productId)}
                imageUrl={imageUrls[productMap.get(p.productId)?.imagePath]}
                totalPlaced={totals.get(p.productId) ?? null}
                canPlace={canPlace}
                busy={busy}
                onSaveQty={onSaveQty}
                onMove={onMove}
                onRemove={onRemove}
              />
            ))}
          </ul>
        )}

        {canPlace && !cell?.removed && (
          <>
            <div className="shelf-subhead">วางสินค้าในช่องนี้</div>
            <AddProduct key={code} products={products} existingIds={existingIds} busy={busy} onAdd={onAdd} />
          </>
        )}

        {editing && (
          <>
            <div className="shelf-subhead">ตั้งค่าช่อง</div>
            <CellSettings key={`${code}:${cell?.label ?? ''}`} code={code} cell={cell} hasProducts={placements.length > 0} busy={busy} onSaveCell={onSaveCell} />
          </>
        )}
      </div>
    </aside>
  )
}
