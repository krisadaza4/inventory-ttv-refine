import { useState } from 'react'
import { formatThaiDate } from '../lib/dateFormat.js'
import {
  DATE_MODE,
  EXPRESS_NOTE,
  PICK_SKIP,
  PICK_SPLIT,
  RESOLUTION,
  buildExpressIssue,
  decodeExpressCsv,
  initialPick,
  lineKey,
  manualRow,
  parseCsv,
  parseInvoiceReport,
  planExpressIssue,
} from '../lib/expressIssue.js'
import { formatQuantity } from '../lib/numberFormat.js'
import { searchProducts } from '../lib/stockRules.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import ProductDialog from './ProductDialog.jsx'

const MAX_OPTIONS = 40

const TAG = {
  [RESOLUTION.MAPPED]: 'จำไว้',
  [RESOLUTION.GUESS]: 'ระบบเดา',
}

// เลือกสินค้าในระบบให้รหัส Express ที่ไม่ตรง: ช่องค้นหา + รายการที่ตรง (ค้นจากรหัส Express ก่อน)
function ProductPicker({ row, products, value, onChange, disabled, label = row.code, allowSkip = true }) {
  const [query, setQuery] = useState(row.code)
  const found = searchProducts(products, query).slice(0, MAX_OPTIONS)
  const current = products.find((p) => p.id === value)
  const options = current && !found.includes(current) ? [current, ...found] : found
  return (
    <div className="express-picker">
      <input
        type="search"
        className="express-search"
        aria-label={`ค้นหาสินค้าสำหรับ ${label}`}
        placeholder="ค้นหารหัสหรือชื่อ"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={disabled}
      />
      <select
        aria-label={`สินค้าในระบบสำหรับ ${label}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      >
        <option value="">— เลือกสินค้า ({found.length === MAX_OPTIONS ? `${MAX_OPTIONS}+` : found.length} รายการ) —</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.sku}
            {p.name !== p.sku ? ` · ${p.name}` : ''} (คงเหลือ {formatQuantity(p.onHand)})
          </option>
        ))}
        {allowSkip && <option value={PICK_SKIP}>ไม่ใช่สินค้าในสต็อก (ไม่ต้องเบิก)</option>}
      </select>
    </div>
  )
}

// ตัวเลือกในช่องเลือกแบบ: สินค้า หรือชุดสินค้า (@รหัสชุด) คงเหลือของชุด = จำนวนชุดที่ประกอบได้จากชิ้นส่วน
function choiceOption(id, bundles = {}, byId) {
  const bundle = bundles[id]
  if (!bundle) return byId.get(id)
  const parts = bundle.items.map((item) => ({ product: byId.get(item.productId), quantity: item.quantity }))
  if (parts.some((part) => !part.product)) return null
  return {
    id,
    sku: bundle.sku,
    name: `ชุด ${parts.map((part) => `${part.product.sku} ×${formatQuantity(part.quantity)}`).join(' + ')}`,
    onHand: Math.min(...parts.map((part) => Math.floor(part.product.onHand / part.quantity))),
  }
}

// เลือกแบบสินค้าของรหัสที่ต้องเลือกทุกครั้ง ชิ้นส่วนละ 1 ช่อง แบ่งจำนวนได้
// เช่น KB5A02 → เตา -K / -C, KB5A02VA → เตา -K / -C และวาล์ว -K / -C เลือกแยกกัน, KB7 → เตา + วาล์ว
function ChoicePicker({ row, byId, pick, onChange, disabled }) {
  const choices = pick.choices ?? []
  const setChoice = (index, next) => {
    const nextChoices = row.resolution.groups.map((_, i) => (i === index ? next : (choices[i] ?? { productId: '', split: {} })))
    onChange({ ...pick, choices: nextChoices })
  }
  return (
    <div className="express-picker">
      {row.resolution.groups.map((ids, index) => {
        const options = ids.map((id) => choiceOption(id, row.resolution.bundles, byId)).filter(Boolean)
        const choice = choices[index] ?? { productId: '', split: {} }
        const base = row.resolution.labels?.[index] ?? options[0]?.sku.split('-')[0] ?? row.code
        return (
          <div key={index} className="express-choice">
            <select
              aria-label={`เลือกแบบ ${base} สำหรับ ${row.code}`}
              value={choice.productId}
              onChange={(e) => setChoice(index, { ...choice, productId: e.target.value })}
              disabled={disabled}
            >
              <option value="">— เลือกแบบ {base} —</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} · {p.name} (คงเหลือ {formatQuantity(p.onHand)})
                </option>
              ))}
              {options.length === 0 && <option disabled>ยังไม่มีสินค้า {base} ในระบบ</option>}
              {options.length > 1 && <option value={PICK_SPLIT}>แบ่งจำนวน ({options.map((p) => p.sku).join(' + ')})</option>}
            </select>
            {choice.productId === PICK_SPLIT && (
              <div className="express-split">
                {options.map((p) => (
                  <label key={p.id}>
                    <span className="mono">{p.sku}</span>
                    <input
                      className="qty-input"
                      inputMode="decimal"
                      aria-label={`จำนวน ${p.sku} สำหรับ ${row.invoiceNo}`}
                      value={choice.split?.[p.id] ?? ''}
                      onChange={(e) => setChoice(index, { ...choice, split: { ...choice.split, [p.id]: e.target.value } })}
                      disabled={disabled}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// หน้าต่าง "เบิกออกจาก CSV (Express)": ไฟล์รายงานใบกำกับสินค้าของฝ่ายขาย อ่านในเบราว์เซอร์ จับคู่รหัส ข้ามรายการที่เคยเบิก
// ตรวจแล้วยืนยันทีเดียว (record_express_issue) วันที่เบิก = วันนี้ (ค่าเริ่มต้น) หรือวันที่ในใบกำกับ
export default function ExpressIssueDialog({ products, role, today, repository, onSaved, onClose }) {
  const [fileName, setFileName] = useState('')
  const [plan, setPlan] = useState(null)
  const [picks, setPicks] = useState({})
  const [removed, setRemoved] = useState(() => new Set())
  const [manualRows, setManualRows] = useState([])
  const [manualCount, setManualCount] = useState(0)
  const [errors, setErrors] = useState({})
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState(null)
  const [confirmClose, setConfirmClose] = useState(false)
  const [dateMode, setDateMode] = useState(DATE_MODE.TODAY)

  const active = products.filter((p) => p.active !== false)
  const byId = new Map(active.map((p) => [p.id, p]))
  const csvRows = plan ? plan.rows.filter((r) => !removed.has(r.key)) : []
  const rows = [...csvRows, ...manualRows]
  // ใบกำกับในไฟล์ที่เลือกผูกรายการเพิ่มเองได้ (ไม่รวมใบที่ถูกยกเลิก)
  const invoiceOptions = plan ? [...new Map(plan.rows.map((r) => [r.invoiceNo, r])).values()] : []
  const busy = reading || saving
  const invoiceCount = new Set(rows.map((r) => r.invoiceNo)).size

  const addManualRow = () => {
    const last = rows[rows.length - 1] ?? invoiceOptions[0]
    if (!last) return
    const row = manualRow(last, manualCount)
    setManualCount((n) => n + 1)
    setManualRows((current) => [...current, row])
    setPicks((current) => ({ ...current, [row.key]: initialPick(row) }))
  }

  const setManualInvoice = (key, invoiceNo) => {
    const invoice = invoiceOptions.find((r) => r.invoiceNo === invoiceNo)
    if (!invoice) return
    setManualRows((current) =>
      current.map((r) => (r.key === key ? { ...r, invoiceNo: invoice.invoiceNo, date: invoice.date, customer: invoice.customer } : r)),
    )
  }

  const removeRow = (row) => {
    if (row.manual) setManualRows((current) => current.filter((r) => r.key !== row.key))
    else setRemoved((current) => new Set(current).add(row.key))
    setErrors((current) => {
      if (!current[row.key]) return current
      const { [row.key]: _removed, ...rest } = current
      return rest
    })
  }

  const handleFile = async (file) => {
    if (!file) return
    setReading(true)
    setServerError(null)
    setErrors({})
    setPlan(null)
    setPicks({})
    setRemoved(new Set())
    setManualRows([])
    setFileName(file.name)
    let parsed
    try {
      parsed = parseInvoiceReport(parseCsv(decodeExpressCsv(await file.arrayBuffer())))
    } catch (thrown) {
      console.error('อ่าน CSV ไม่ได้', file.name, thrown)
      parsed = { invoices: [], error: 'อ่านไฟล์ไม่ได้ (ไม่ใช่ CSV หรือไฟล์เสีย)' }
    }
    if (parsed.error) {
      setReading(false)
      setServerError(parsed.error)
      return
    }
    const [issuedResult, bundleResult, mapResult] = await Promise.all([
      repository.listExpressIssued(parsed.invoices.map((i) => i.invoiceNo)),
      repository.listBundles(),
      repository.listExpressMappings(),
    ])
    setReading(false)
    const failed = issuedResult.error ?? bundleResult.error ?? mapResult.error
    if (failed) {
      setServerError(`โหลดข้อมูลไม่ได้: ${failed}`)
      return
    }
    const issued = new Set(issuedResult.rows.map((r) => lineKey(r.invoiceNo, r.code)))
    const next = planExpressIssue(parsed.invoices, { products: active, bundles: bundleResult.bundles, mappings: mapResult.mappings }, issued)
    setPlan(next)
    setPicks(Object.fromEntries(next.rows.map((r) => [r.key, initialPick(r)])))
  }

  const setPick = (key, pick) => {
    setPicks((current) => ({ ...current, [key]: pick }))
    setErrors((current) => {
      if (!current[key]) return current
      const { [key]: _removed, ...rest } = current
      return rest
    })
  }

  const requestClose = () => {
    if (busy) return
    if (rows.length > 0) setConfirmClose(true)
    else onClose()
  }

  const handleSave = async () => {
    setServerError(null)
    const checked = buildExpressIssue(rows, picks, active, role, today, dateMode)
    setErrors(checked.errors)
    if (Object.keys(checked.errors).length > 0) {
      setServerError('มีรายการที่ยังไม่ถูกต้อง กรุณาแก้ไขช่องที่ขึ้นสีแดงก่อน')
      return
    }
    if (checked.items.length === 0) {
      setServerError('ไม่มีสินค้าที่จะเบิก')
      return
    }
    setSaving(true)
    const { saved, error } = await repository.recordExpressIssue(checked)
    setSaving(false)
    if (error) {
      setServerError(`ไม่ได้เบิกออก (ไม่มีรายการไหนถูกบันทึก): ${error}`)
      return
    }
    onSaved(`เบิกออกจาก CSV ${saved} รายการแล้ว (${invoiceCount} ใบกำกับ)`)
  }

  const renderTarget = (row) => {
    const r = row.resolution
    const pick = picks[row.key] ?? initialPick(row)
    if (r.kind === RESOLUTION.EXACT) {
      const p = byId.get(r.productId)
      return (
        <span className="mono">
          {p.sku} <span className="dim">(คงเหลือ {formatQuantity(p.onHand)})</span>
        </span>
      )
    }
    if (r.kind === RESOLUTION.BUNDLE) {
      return (
        <span>
          <span className="bundle-tag">ชุด</span>{' '}
          <span className="mono">
            {r.items.map((item) => `${byId.get(item.productId)?.sku ?? '?'} ×${formatQuantity(item.quantity * row.quantity)}`).join(' + ')}
          </span>
        </span>
      )
    }
    if (r.kind === RESOLUTION.CHOICE) {
      return <ChoicePicker row={row} byId={byId} pick={pick} onChange={(next) => setPick(row.key, next)} disabled={saving} />
    }
    if (row.manual) {
      return (
        <ProductPicker
          row={{ ...row, code: '' }}
          label={`รายการเพิ่มเอง ${row.invoiceNo}`}
          products={active}
          value={pick.productId}
          onChange={(productId) => setPick(row.key, { ...pick, productId })}
          disabled={saving}
          allowSkip={false}
        />
      )
    }
    return (
      <>
        {TAG[r.kind] && <span className="express-tag">{TAG[r.kind]}</span>}
        <ProductPicker
          row={row}
          products={active}
          value={pick.productId}
          onChange={(productId) => setPick(row.key, { ...pick, productId })}
          disabled={saving}
        />
      </>
    )
  }

  return (
    <>
      <ProductDialog open label="เบิกออกจาก CSV (Express)" onRequestClose={requestClose} className="product-dialog bulk-issue-dialog">
        <div className="panel">
          <div className="panel-head">
            <span>เบิกออกจาก CSV ใบกำกับสินค้า (Express · ฝ่ายขาย)</span>
            {invoiceOptions.length > 0 && (
              <button type="button" className="btn sm" onClick={addManualRow} disabled={busy}>
                + เพิ่มรายการเบิกเอง
              </button>
            )}
          </div>
          <div className="panel-body bulk-issue-body">
            <div className="issue-top">
              <label className="btn pdf-pick">
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    handleFile(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
                เลือกไฟล์ CSV
              </label>
              <span className="dim pdf-hint">
                รายงานใบกำกับสินค้า เรียงตามวันที่ จาก Express · เลือกวันที่เบิกได้ · หมายเหตุ "{EXPRESS_NOTE} เลขใบกำกับ ลูกค้า"
              </span>
            </div>

            {reading && (
              <p className="dim" role="status">
                กำลังอ่านไฟล์…
              </p>
            )}

            {plan && (
              <p className="dim express-summary">
                <span className="mono">{fileName}</span> · {invoiceCount} ใบกำกับ · {rows.length} รายการที่จะเบิก
              </p>
            )}

            {plan && (
              <fieldset className="express-date" disabled={busy}>
                <legend>วันที่เบิก</legend>
                <label>
                  <input
                    type="radio"
                    name="express-date-mode"
                    checked={dateMode === DATE_MODE.TODAY}
                    onChange={() => {
                      setDateMode(DATE_MODE.TODAY)
                      setErrors({})
                    }}
                  />{' '}
                  วันนี้ ({formatThaiDate(today)}) <span className="dim">· วันที่จัดของออกจากคลัง</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="express-date-mode"
                    checked={dateMode === DATE_MODE.INVOICE}
                    onChange={() => {
                      setDateMode(DATE_MODE.INVOICE)
                      setErrors({})
                    }}
                  />{' '}
                  ตามวันที่ในใบกำกับ
                </label>
              </fieldset>
            )}

            {plan && plan.cancelled.length > 0 && (
              <p className="pdf-warn-text">ข้ามใบที่ถูกยกเลิก: {plan.cancelled.map((i) => i.invoiceNo).join(', ')}</p>
            )}

            {plan && plan.skipped.length > 0 && (
              <details className="pdf-skipped">
                <summary>ข้าม {plan.skipped.length} รายการ: เคยเบิกไปแล้ว</summary>
                <ul>
                  {plan.skipped.map((s, i) => (
                    <li key={`${s.invoiceNo}-${s.code}-${i}`}>
                      <span className="mono">{s.invoiceNo}</span> · <span className="mono">{s.code}</span> × {formatQuantity(s.quantity)} ·{' '}
                      {s.customer}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {!plan && !reading && !serverError && (
              <p className="empty dim">เลือกไฟล์ CSV "รายงานใบกำกับสินค้า" ที่ส่งออกจากโปรแกรม Express</p>
            )}

            {plan && rows.length === 0 && <p className="empty dim">ไม่มีรายการที่จะเบิก</p>}

            {rows.length > 0 && (
              <div className="table-wrap">
                <table className="issue-table cards-sm express-table">
                  <thead>
                    <tr>
                      <th>ใบกำกับ</th>
                      <th>รหัสใน Express</th>
                      <th className="num">จำนวน</th>
                      <th>สินค้าที่เบิกออก</th>
                      <th>
                        <span className="sr-only">ลบรายการ</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const err = errors[row.key]
                      const pick = picks[row.key] ?? initialPick(row)
                      return (
                        <tr key={row.key} className={err ? 'row-error' : undefined}>
                          <td className="cell-main">
                            {row.manual ? (
                              <select
                                className="express-invoice"
                                aria-label="ใบกำกับของรายการเพิ่มเอง"
                                value={row.invoiceNo}
                                onChange={(e) => setManualInvoice(row.key, e.target.value)}
                                disabled={saving}
                              >
                                {invoiceOptions.map((inv) => (
                                  <option key={inv.invoiceNo} value={inv.invoiceNo}>
                                    {inv.invoiceNo} · {inv.customer}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="mono">{row.invoiceNo}</span>
                            )}{' '}
                            <span className="dim">{formatThaiDate(row.date)}</span>
                            <div className="sub">{row.customer}</div>
                          </td>
                          <td data-label="รหัสใน Express">
                            {row.manual ? (
                              <span className="express-tag">{row.description}</span>
                            ) : (
                              <>
                                <span className="mono">{row.code}</span>
                                <div className="sub">{row.description}</div>
                              </>
                            )}
                          </td>
                          <td className="num nowrap" data-label="จำนวน">
                            {row.manual ? (
                              <input
                                className="qty-input"
                                inputMode="decimal"
                                aria-label={`จำนวนรายการเพิ่มเอง ${row.invoiceNo}`}
                                value={pick.quantity ?? ''}
                                onChange={(e) => setPick(row.key, { ...pick, quantity: e.target.value })}
                                disabled={saving}
                              />
                            ) : (
                              <>
                                {formatQuantity(row.quantity)} {row.unit}
                              </>
                            )}
                          </td>
                          <td className="cell-wide" data-label="สินค้าที่เบิกออก">
                            {renderTarget(row)}
                            {err && <div className="err">{err}</div>}
                          </td>
                          <td className="cell-remove">
                            <button
                              type="button"
                              className="btn sm"
                              aria-label={`เอา ${row.invoiceNo} ${row.code || 'รายการเพิ่มเอง'} ออกจากรายการ`}
                              onClick={() => removeRow(row)}
                              disabled={saving}
                            >
                              ✕
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {serverError && (
              <p className="alert form-alert" role="alert">
                {serverError}
              </p>
            )}
          </div>
          <div className="form-actions spread">
            <span className="dim issue-hint">บันทึกทั้งไฟล์พร้อมกัน รหัสที่เลือกจะถูกจำไว้ ใบกำกับที่เบิกแล้วจะถูกข้ามในครั้งถัดไป</span>
            <span className="issue-buttons">
              <button type="button" className="btn" onClick={requestClose} disabled={busy}>
                ยกเลิก
              </button>
              <button type="button" className="btn primary" onClick={handleSave} disabled={busy || rows.length === 0}>
                {saving ? 'กำลังบันทึก…' : `ยืนยันการเบิกออก ${rows.length} รายการ`}
              </button>
            </span>
          </div>
        </div>
      </ProductDialog>
      <ConfirmDialog
        request={
          confirmClose
            ? {
                title: 'ปิดหน้าต่างนี้?',
                message: 'รายการที่อ่านจากไฟล์ยังไม่ได้เบิก และจะหายไป',
                confirmLabel: 'ปิดโดยไม่เบิก',
                danger: true,
              }
            : null
        }
        onAnswer={(ok) => {
          setConfirmClose(false)
          if (ok) onClose()
        }}
      />
    </>
  )
}
