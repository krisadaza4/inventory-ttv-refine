import { useEffect, useRef } from 'react'
import { formatQuantity } from '../lib/numberFormat.js'
import { cellHue, formatCellCode, gridLayout } from '../lib/shelf.js'

// สีพื้นช่อง: สีที่ตั้งเอง > สีอัตโนมัติจากรหัสสินค้าตัวแรก > ไม่มีสี
function cellTone(cell, first) {
  if (cell?.color === 'gray') return { '--shelf-h': 0, '--shelf-s': '0%' }
  if (cell?.color) return { '--shelf-h': Number(cell.color) }
  if (first) return { '--shelf-h': cellHue(first.sku) }
  return null
}

// ผังของโซนเดียว ชั้นบนสุดอยู่บน คลิก/Enter = เลือกช่อง
// editing = แสดงปุ่ม เว้น/ติด ทางเดินเหนือคอลัมน์
export default function ShelfGrid({ zone, cellMap, byCell, productMap, hits, selectedKey, editing, onSelect, onToggleGap }) {
  const selectedRef = useRef(null)
  const layout = gridLayout(zone)
  const gaps = new Set(zone.gapAfter)

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [selectedKey, zone.code])

  const heads = Array.from({ length: zone.cols }, (_, i) => {
    const c = i + 1
    return (
      <div key={`h${c}`} className="shelf-colhead" style={{ gridColumn: layout.positions[c], gridRow: 1 }}>
        <span title={`คอลัมน์ ${c}`}>{editing ? c : `คอลัมน์ ${c}`}</span>
        {editing && c < zone.cols && (
          <button
            type="button"
            className="btn sm"
            title={gaps.has(c) ? 'ยุบทางเดินหลังคอลัมน์นี้' : 'เว้นทางเดินหลังคอลัมน์นี้'}
            onClick={() => onToggleGap(c)}
          >
            {gaps.has(c) ? 'ติด' : 'เว้น'}
          </button>
        )}
      </div>
    )
  })

  const cells = []
  for (let level = zone.levels; level >= 1; level -= 1) {
    for (let col = 1; col <= zone.cols; col += 1) {
      const key = formatCellCode(zone.code, col, level)
      const cell = cellMap.get(key)
      const list = byCell.get(key) ?? []
      const first = list.length > 0 ? productMap.get(list[0].productId) : null
      const tone = cellTone(cell, first)
      const selected = key === selectedKey
      const classes = ['shelf-cell']
      if (level === 1) classes.push('ground')
      if (cell?.removed) classes.push('gone')
      if (tone) classes.push('toned')
      if (hits.has(key)) classes.push('hit')
      if (selected) classes.push('sel')
      const title = cell?.label || key
      cells.push(
        <button
          key={key}
          ref={selected ? selectedRef : undefined}
          type="button"
          className={classes.join(' ')}
          style={{ gridColumn: layout.positions[col], gridRow: zone.levels - level + 2, ...tone }}
          aria-pressed={selected}
          aria-label={`ช่อง ${key}${cell?.label ? ` (${cell.label})` : ''}${list.length ? ` มีสินค้า ${list.length} รายการ` : ' ว่าง'}${cell?.removed ? ' ถูกลบออกจากผัง' : ''}`}
          onClick={() => onSelect(key)}
        >
          <span className="shelf-body">
            {first && (
              <>
                <span className="shelf-name">{first.sku}</span>
                {list[0].qty !== null && <b>= {formatQuantity(list[0].qty)}</b>}
                {list.length > 1 && <small>+{list.length - 1} รายการ</small>}
              </>
            )}
            {list.length > 0 && !first && <small>ไม่พบสินค้า</small>}
          </span>
          <span className="shelf-tag">{title}</span>
        </button>,
      )
    }
  }

  return (
    <div className="shelf-scroll">
      <div className="shelf-grid" style={{ gridTemplateColumns: layout.template, minWidth: layout.minWidth }}>
        {heads}
        {cells}
      </div>
    </div>
  )
}
