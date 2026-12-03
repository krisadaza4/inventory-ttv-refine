import { useState } from 'react'
import { formatCellCode, parseLegacyExport, planLegacyImport, planLocationImport } from '../lib/shelf.js'
import ProductDialog from './ProductDialog.jsx'

const SOURCE = { LEGACY: 'legacy', LOCATION: 'location' }
const PREVIEW_ROWS = 50

function PlanPreview({ plan }) {
  return (
    <div className="shelf-import-preview">
      <ul className="shelf-import-counts">
        {plan.zones && plan.zones.length > 0 && <li>ปรับขนาด/ทางเดินโซน: {plan.zones.map((z) => `${z.code} (${z.cols}×${z.levels})`).join(', ')}</li>}
        {plan.cells && plan.cells.length > 0 && <li>ตั้งชื่อ/สี/ลบช่อง: {plan.cells.length} ช่อง</li>}
        <li>
          <b>วางสินค้าได้ {plan.placements.length} รายการ</b>
        </li>
        {plan.unmatched?.length > 0 && <li className="shelf-warn">จับคู่ไม่ได้ {plan.unmatched.length} รายการ (ไม่นำเข้า)</li>}
        {plan.skipped?.length > 0 && <li className="dim">location แปลงเป็นรหัสช่องไม่ได้ {plan.skipped.length} รายการ (ต้องวางเอง)</li>}
      </ul>
      {plan.unmatched?.length > 0 && (
        <div className="table-wrap shelf-import-table">
          <table>
            <thead>
              <tr>
                <th>ช่อง</th>
                <th>ชื่อในผังเดิม</th>
                <th>เหตุผล</th>
              </tr>
            </thead>
            <tbody>
              {plan.unmatched.slice(0, PREVIEW_ROWS).map((u) => (
                <tr key={u.code}>
                  <td className="mono">{u.code}</td>
                  <td>{u.name}</td>
                  <td className="dim">{u.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {plan.skipped?.length > 0 && (
        <div className="table-wrap shelf-import-table">
          <table>
            <thead>
              <tr>
                <th>สินค้า</th>
                <th>location เดิม</th>
              </tr>
            </thead>
            <tbody>
              {plan.skipped.slice(0, PREVIEW_ROWS).map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.sku}</td>
                  <td>{p.location}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {plan.placements.length > 0 && (
        <details>
          <summary>ดูรายการที่จะวาง</summary>
          <ul className="shelf-import-list">
            {plan.placements.slice(0, 200).map((p) => (
              <li key={`${p.productId}-${p.zoneCode}-${p.col}-${p.level}`}>
                <span className="mono">{formatCellCode(p.zoneCode, p.col, p.level)}</span> ← {p.product.sku}
                {p.qty !== null && ` (${p.qty})`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

// นำเข้าผังครั้งแรก: จากไฟล์ที่ส่งออกจาก shelf-plan.html หรือจากช่อง location เดิมของสินค้า
export default function ShelfImportDialog({ open, products, zones, placements, repository, onClose, onImported }) {
  const [source, setSource] = useState(SOURCE.LEGACY)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const parsed = source === SOURCE.LEGACY && text.trim() ? parseLegacyExport(text) : null
  let plan = null
  if (source === SOURCE.LOCATION) plan = planLocationImport(products, zones, placements)
  else if (parsed?.data) plan = planLegacyImport(parsed.data, products, zones)

  const readFile = async (file) => {
    if (!file) return
    setText(await file.text())
  }

  const runImport = async () => {
    if (!plan) return
    setBusy(true)
    setError(null)
    const { saved, error: failed } = await repository.importShelf({ zones: plan.zones ?? [], cells: plan.cells ?? [], placements: plan.placements })
    setBusy(false)
    if (failed) {
      setError(failed)
      return
    }
    setText('')
    onImported(`นำเข้าแล้ว วางสินค้า ${saved} รายการ`)
  }

  const nothing = !plan || (plan.placements.length === 0 && !(plan.zones?.length || plan.cells?.length))

  return (
    <ProductDialog open={open} label="นำเข้าผังชั้นวาง" onRequestClose={() => !busy && onClose()} className="product-dialog shelf-import-dialog">
      <div className="panel">
        <div className="panel-head">นำเข้าผังชั้นวาง</div>
        <div className="panel-body">
          <div className="view-tabs" role="group" aria-label="นำเข้าจาก">
            <button type="button" className="btn sm" aria-pressed={source === SOURCE.LEGACY} onClick={() => setSource(SOURCE.LEGACY)}>
              จากผังเดิม (shelf-plan.html)
            </button>
            <button type="button" className="btn sm" aria-pressed={source === SOURCE.LOCATION} onClick={() => setSource(SOURCE.LOCATION)}>
              จากช่อง &quot;ที่เก็บ&quot; ของสินค้า
            </button>
          </div>

          {source === SOURCE.LEGACY ? (
            <div className="shelf-import-source">
              <p className="hint">
                เปิดไฟล์ shelf-plan.html ในเครื่องที่เคยกรอกไว้ กดปุ่ม &quot;ส่งออกไปแอป&quot; จะได้ไฟล์ .json แล้วเลือกไฟล์นั้นที่นี่ (หรือวางข้อความ JSON)
                ชื่อในผังเดิมจะจับคู่กับรหัสสินค้า รหัสเดิม หรือชื่อสินค้า จำนวนในผังเดิมนำมาเป็นจำนวนในช่อง
              </p>
              <input type="file" accept=".json,application/json" onChange={(e) => readFile(e.target.files?.[0])} aria-label="เลือกไฟล์ JSON" />
              <textarea rows={4} placeholder="หรือวางข้อความ JSON ที่นี่" value={text} onChange={(e) => setText(e.target.value)} aria-label="ข้อความ JSON" />
              {parsed?.error && <div className="err">{parsed.error}</div>}
            </div>
          ) : (
            <p className="hint">
              ใช้ค่า &quot;ที่เก็บ&quot; เดิมของสินค้าที่เขียนเป็นรหัสช่องครบ (เช่น A-01-6) วางลงผังให้อัตโนมัติ ข้ามสินค้าที่อยู่ในผังแล้ว ค่าที่ไม่มีชั้น เช่น
              &quot;แลค A4&quot; ต้องวางเอง
            </p>
          )}

          {plan && <PlanPreview plan={plan} />}
          {error && (
            <p className="alert" role="alert">
              นำเข้าไม่สำเร็จ: {error}
            </p>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            ปิด
          </button>
          <button type="button" className="btn primary" onClick={runImport} disabled={busy || nothing}>
            {busy ? 'กำลังนำเข้า…' : 'ยืนยันนำเข้า'}
          </button>
        </div>
      </div>
    </ProductDialog>
  )
}
