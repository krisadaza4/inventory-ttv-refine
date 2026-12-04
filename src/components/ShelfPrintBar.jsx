import { useState } from 'react'
import { printColumnRange, printHtml, shelfPrintHtml } from '../lib/shelfPrint.js'

// แถบเลือกช่วงคอลัมน์ของโซนที่เปิดอยู่ แล้วพิมพ์ (ค่าเริ่มต้น = ทั้งโซน)
export default function ShelfPrintBar({ zone, cellMap, byCell, productMap, onClose }) {
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(zone.cols)
  const cols = Array.from({ length: zone.cols }, (_, i) => i + 1)
  const range = printColumnRange(zone, from, to)
  const count = range.to - range.from + 1

  const print = () => printHtml(shelfPrintHtml({ zone, from, to, cellMap, byCell, productMap }))

  return (
    <div className="toolbar shelf-print" role="group" aria-label={`พิมพ์โซน ${zone.code}`}>
      <span>
        พิมพ์โซน <b>{zone.code}</b> คอลัมน์
      </span>
      <select aria-label="ตั้งแต่คอลัมน์" value={from} onChange={(e) => setFrom(Number(e.target.value))}>
        {cols.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <span>ถึง</span>
      <select aria-label="ถึงคอลัมน์" value={to} onChange={(e) => setTo(Number(e.target.value))}>
        {cols.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn sm"
        disabled={from === 1 && to === zone.cols}
        onClick={() => {
          setFrom(1)
          setTo(zone.cols)
        }}
      >
        ทั้งโซน
      </button>
      <span className="dim">
        {count} คอลัมน์ × {zone.levels} ชั้น · A4 แนวนอน{count > 12 ? ' (คอลัมน์เยอะ ตัวหนังสือจะเล็ก)' : ''}
      </span>
      <button type="button" className="btn primary sm" onClick={print}>
        พิมพ์
      </button>
      <button type="button" className="btn sm" onClick={onClose}>
        ปิด
      </button>
    </div>
  )
}
