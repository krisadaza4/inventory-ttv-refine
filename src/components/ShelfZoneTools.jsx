import { useState } from 'react'
import { MAX_COLS, MAX_LEVELS, defaultGaps } from '../lib/shelf.js'

function Stepper({ label, value, min, max, busy, onChange }) {
  return (
    <div className="shelf-stepper" role="group" aria-label={label}>
      <button type="button" className="btn sm" aria-label={`ลด${label}`} disabled={busy || value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span>
        {label} <b>{value}</b>
      </span>
      <button type="button" className="btn sm" aria-label={`เพิ่ม${label}`} disabled={busy || value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  )
}

// แถบเครื่องมือโหมดแก้ผังของโซนที่เลือก (Developer / Store/QC)
export default function ShelfZoneTools({ zone, busy, onResize, onSaveZone, onDeleteZone }) {
  const [name, setName] = useState(zone.name)
  const shift = (delta) => onSaveZone({ ...zone, gapAfter: zone.gapAfter.map((g) => g + delta).filter((g) => g >= 1 && g < zone.cols) })

  return (
    <div className="toolbar shelf-tools">
      <Stepper label="คอลัมน์" value={zone.cols} min={1} max={MAX_COLS} busy={busy} onChange={(cols) => onResize(cols, zone.levels)} />
      <Stepper label="ชั้น" value={zone.levels} min={1} max={MAX_LEVELS} busy={busy} onChange={(levels) => onResize(zone.cols, levels)} />
      <div className="shelf-stepper" role="group" aria-label="ทางเดิน">
        <span>แร็คติดกัน</span>
        {[2, 3].map((n) => (
          <button key={n} type="button" className="btn sm" disabled={busy} onClick={() => onSaveZone({ ...zone, gapAfter: defaultGaps(zone.cols, n) })}>
            {n} อัน
          </button>
        ))}
        <button type="button" className="btn sm" disabled={busy} title="เลื่อนทางเดินไปทางซ้าย" aria-label="เลื่อนทางเดินไปทางซ้าย" onClick={() => shift(-1)}>
          ◀
        </button>
        <button type="button" className="btn sm" disabled={busy} title="เลื่อนทางเดินไปทางขวา" aria-label="เลื่อนทางเดินไปทางขวา" onClick={() => shift(1)}>
          ▶
        </button>
      </div>
      <form
        className="shelf-stepper"
        onSubmit={(e) => {
          e.preventDefault()
          onSaveZone({ ...zone, name: name.trim() })
        }}
      >
        <input maxLength={60} placeholder={`ชื่อโซน ${zone.code}`} aria-label="ชื่อโซน" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn sm" disabled={busy || name.trim() === zone.name}>
          บันทึกชื่อ
        </button>
      </form>
      <button type="button" className="btn sm btn-cancel" disabled={busy} onClick={onDeleteZone}>
        ลบโซน {zone.code}
      </button>
    </div>
  )
}
