import { useEffect, useRef, useState } from 'react'
import {
  LOT_NO_MAX,
  LOT_SOURCE_LABEL,
  NOTE_MAX,
  formatMoney,
  formatUnitCost,
  parseLotQty,
  parseUnitCost,
} from '../lib/costs.js'
import { formatThaiDate, formatThaiDateTime, toIsoDate } from '../lib/dateFormat.js'
import { formatQuantity } from '../lib/numberFormat.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import ProductDialog from './ProductDialog.jsx'
import ThaiDateInput from './ThaiDateInput.jsx'

const lotText = (lot, unit) =>
  [
    formatThaiDate(lot.lotDate),
    lot.lotNo && `ล็อต ${lot.lotNo}`,
    `${lot.qty === null ? 'ไม่ระบุจำนวน' : `${formatQuantity(lot.qty)} ${unit}`} × ${formatUnitCost(lot.unitCost)}`,
  ]
    .filter(Boolean)
    .join(' · ')

const historyText = (h, unit) => {
  if (h.action === 'insert') return `เพิ่ม ${lotText(h.newLot, unit)}`
  if (h.action === 'delete') return `ลบ ${lotText(h.oldLot, unit)}`
  return `แก้ ${lotText(h.oldLot, unit)} → ${lotText(h.newLot, unit)}`
}

// ฟอร์มเพิ่ม/แก้ 1 ล็อต (lot = null คือเพิ่มใหม่)
function LotForm({ product, lot, repository, onSaved, onCancel }) {
  const today = toIsoDate(new Date())
  const [lotDate, setLotDate] = useState(lot?.lotDate ?? today)
  const [lotNo, setLotNo] = useState(lot?.lotNo ?? '')
  const [qtyText, setQtyText] = useState(lot && lot.qty !== null ? String(lot.qty) : '')
  const [costText, setCostText] = useState(lot ? String(lot.unitCost) : '')
  const [note, setNote] = useState(lot?.note ?? '')
  const [errors, setErrors] = useState({})
  const [saveError, setSaveError] = useState(null)
  const [busy, setBusy] = useState(false)
  const formRef = useRef(null)

  // หลายล็อต ฟอร์มอยู่ใต้ตาราง: เลื่อนให้เห็นทันที
  // ต้องมีปีกกา: Chrome รุ่นใหม่คืน Promise จาก scrollIntoView ถ้าส่งคืนออกไป React จะเรียกเป็น cleanup แล้วแอปพังทั้งหน้า
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  const save = async (e) => {
    e.preventDefault()
    const qty = parseLotQty(qtyText)
    const cost = parseUnitCost(costText)
    if (qty.error || cost.error) {
      setErrors({ qty: qty.error, cost: cost.error })
      return
    }
    setBusy(true)
    setSaveError(null)
    const { error } = await repository.saveCostLot({
      id: lot?.id,
      productId: product.id,
      lotDate,
      lotNo,
      qty: qty.value,
      unitCost: cost.value,
      note,
    })
    setBusy(false)
    if (error) setSaveError(error)
    else onSaved()
  }

  return (
    <form ref={formRef} className="lot-form" onSubmit={save} noValidate>
      <div className="lot-form-head">{lot ? 'แก้ไขล็อต' : 'เพิ่มล็อต'}</div>
      <div className="lot-form-grid">
        <div>
          <label htmlFor="lot-date">วันที่ของล็อต</label>
          <ThaiDateInput id="lot-date" value={lotDate} max={today} onChange={setLotDate} />
        </div>
        <div>
          <label htmlFor="lot-no">เลขล็อต</label>
          <input id="lot-no" autoComplete="off" maxLength={LOT_NO_MAX} placeholder="ไม่มีก็เว้นว่างได้" value={lotNo} onChange={(e) => setLotNo(e.target.value)} />
        </div>
        <div>
          <label htmlFor="lot-qty">จำนวนรับเข้า ({product.unit})</label>
          <input
            id="lot-qty"
            inputMode="decimal"
            autoComplete="off"
            placeholder="ไม่ทราบก็เว้นว่างได้"
            value={qtyText}
            onChange={(e) => {
              setQtyText(e.target.value)
              setErrors((prev) => ({ ...prev, qty: null }))
            }}
            aria-invalid={Boolean(errors.qty)}
          />
          {errors.qty && <div className="err">{errors.qty}</div>}
        </div>
        <div>
          <label htmlFor="lot-cost">ราคาทุนต่อ{product.unit} (บาท) *</label>
          <input
            id="lot-cost"
            inputMode="decimal"
            autoComplete="off"
            placeholder="เช่น 125.50"
            value={costText}
            onChange={(e) => {
              setCostText(e.target.value)
              setErrors((prev) => ({ ...prev, cost: null }))
            }}
            aria-invalid={Boolean(errors.cost)}
          />
          {errors.cost && <div className="err">{errors.cost}</div>}
        </div>
        <div className="lot-form-wide">
          <label htmlFor="lot-note">หมายเหตุ</label>
          <input id="lot-note" autoComplete="off" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <p className="hint">ราคาก่อน VAT รวมค่าใช้จ่ายซื้อแล้ว · ถ้าเว้นจำนวน ล็อตนี้จะรับของส่วนที่ล็อตอื่นไม่ครอบคลุม</p>
      {saveError && (
        <p className="alert" role="alert">
          บันทึกไม่สำเร็จ: {saveError}
        </p>
      )}
      <div className="lot-form-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          ยกเลิก
        </button>
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? 'กำลังบันทึก…' : 'บันทึกล็อต'}
        </button>
      </div>
    </form>
  )
}

// หน้าต่างล็อตของสินค้า 1 รายการ: ดูของที่เหลือแต่ละล็อต เพิ่ม/แก้/ลบ วันที่-ล็อต-จำนวน-ราคา และประวัติ
// row จาก buildCostRows, onChanged = บันทึกแล้ว ให้หน้าโหลดล็อตใหม่ (หน้าต่างยังเปิดอยู่)
export default function CostLotsDialog({ row, repository, onChanged, onClose }) {
  const { product } = row
  // null | 'new' | id ของล็อตที่กำลังแก้
  const [editing, setEditing] = useState(row.lots.length === 0 ? 'new' : null)
  const [deleting, setDeleting] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const [history, setHistory] = useState({ state: 'loading', items: [], error: null })

  useEffect(() => {
    let active = true
    repository.listLotHistory(product.id).then((r) => {
      if (active) setHistory({ state: r.error ? 'error' : 'ready', items: r.history, error: r.error })
    })
    return () => {
      active = false
    }
  }, [repository, product.id, version])

  const changed = () => {
    setEditing(null)
    setError(null)
    setVersion((n) => n + 1)
    onChanged()
  }

  const remove = async (answer) => {
    const lot = deleting
    setDeleting(null)
    if (!answer) return
    const { error: err } = await repository.deleteCostLot(lot.id)
    if (err) setError(err)
    else changed()
  }

  const editingLot = row.lots.find((l) => l.id === editing) ?? null

  return (
    <ProductDialog open label={`ต้นทุนต่อล็อต ${product.sku}`} onRequestClose={onClose} className="product-dialog lots-dialog">
      <div className="panel">
        <div className="panel-head">
          <span>
            ต้นทุนต่อล็อต · <span className="mono">{product.sku}</span>
          </span>
        </div>
        <div className="panel-body lots-body">
          {product.name !== product.sku && <p className="dim">{product.name}</p>}
          <p className="lots-total">
            คงเหลือ <b>{formatQuantity(product.onHand)}</b> {product.unit}
            {row.hasCost && (
              <>
                {' '}
                · มูลค่า <b>{formatMoney(row.value)}</b> บาท
              </>
            )}
          </p>

          {row.lots.length > 0 && (
            <div className="table-wrap">
              <table className="lots-table lots-cards">
                <thead>
                  <tr>
                    <th>วันที่ / ล็อต</th>
                    <th className="num">รับเข้า</th>
                    <th className="num" title="รับเข้า − เหลือ คิดแบบเข้าก่อนออกก่อน">
                      เบิกออก
                    </th>
                    <th className="num">เหลือ</th>
                    <th className="num">ทุน/หน่วย</th>
                    <th className="num">มูลค่า</th>
                    <th aria-label="จัดการ" />
                  </tr>
                </thead>
                <tbody>
                  {row.lots.map((l) => (
                    <tr key={l.id} className={l.remaining === 0 ? 'lot-empty' : undefined}>
                      <td>
                        {formatThaiDate(l.lotDate)}
                        <div className="sub">
                          {l.lotNo && <span className="mono">{l.lotNo} · </span>}
                          {LOT_SOURCE_LABEL[l.source] ?? l.source}
                        </div>
                        {l.note && <div className="sub">{l.note}</div>}
                      </td>
                      <td className="num" data-label="รับเข้า">{l.qty === null ? <span className="dim">ไม่ระบุ</span> : formatQuantity(l.qty)}</td>
                      <td className="num" data-label="เบิกออก">{l.issued === null ? <span className="dim">–</span> : formatQuantity(l.issued)}</td>
                      <td className="num" data-label="เหลือ">{l.remaining === 0 ? <span className="dim">หมด</span> : <b>{formatQuantity(l.remaining)}</b>}</td>
                      <td className="num" data-label="ทุน/หน่วย">{formatUnitCost(l.unitCost)}</td>
                      <td className="num" data-label="มูลค่า">{l.remaining === 0 ? <span className="dim">–</span> : formatMoney(l.value)}</td>
                      <td className="lot-actions">
                        <button type="button" className="btn sm" onClick={() => setEditing(l.id)}>
                          แก้ไข
                        </button>
                        <button type="button" className="btn sm btn-cancel" onClick={() => setDeleting(l)}>
                          ลบ
                        </button>
                      </td>
                    </tr>
                  ))}
                  {row.extraQty > 0 && (
                    <tr className="lot-extra">
                      <td>
                        เกินจำนวนรับเข้า
                        <div className="sub">ใช้ราคาเฉลี่ยของทุกล็อตไปก่อน</div>
                      </td>
                      <td className="num dim" data-label="รับเข้า">–</td>
                      <td className="num dim" data-label="เบิกออก">–</td>
                      <td className="num" data-label="เหลือ">
                        <b>{formatQuantity(row.extraQty)}</b>
                      </td>
                      <td className="num" data-label="ทุน/หน่วย">≈ {formatUnitCost(row.extraCost)}</td>
                      <td className="num" data-label="มูลค่า">≈ {formatMoney(row.extraValue)}</td>
                      <td />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {error && (
            <p className="alert" role="alert">
              ลบไม่สำเร็จ: {error}
            </p>
          )}

          {editing === null ? (
            <button type="button" className="btn lot-add" onClick={() => setEditing('new')}>
              + เพิ่มล็อต
            </button>
          ) : (
            <LotForm
              key={editing}
              product={product}
              lot={editingLot}
              repository={repository}
              onSaved={changed}
              onCancel={() => (row.lots.length === 0 ? onClose() : setEditing(null))}
            />
          )}

          <details className="cost-history">
            <summary className="cost-history-head">
              ประวัติการแก้ไข{history.state === 'ready' && ` (${history.items.length})`}
            </summary>
            {history.state === 'loading' && <p className="dim">กำลังโหลด…</p>}
            {history.state === 'error' && <p className="dim">โหลดประวัติไม่สำเร็จ: {history.error}</p>}
            {history.state === 'ready' && history.items.length === 0 && <p className="dim">ยังไม่มีประวัติ</p>}
            {history.items.length > 0 && (
              <ul>
                {history.items.map((h) => (
                  <li key={h.id}>
                    <span className="dim">{formatThaiDateTime(h.changedAt)}</span> {historyText(h, product.unit)}
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>
      </div>
      <ConfirmDialog
        request={
          deleting && {
            title: 'ลบล็อต',
            message: `ลบล็อต ${lotText(deleting, product.unit)} ของ ${product.sku}? (ประวัติยังเก็บไว้)`,
            confirmLabel: 'ลบล็อต',
            danger: true,
          }
        }
        onAnswer={remove}
      />
    </ProductDialog>
  )
}
