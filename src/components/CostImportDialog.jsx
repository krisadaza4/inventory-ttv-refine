import { useState } from 'react'
import { ISSUE_LABEL, groupIssues, parseCostFile, planCostImport, rowRanges } from '../lib/costLotImport.js'
import { formatUnitCost } from '../lib/costs.js'
import { formatThaiDate } from '../lib/dateFormat.js'
import { formatQuantity } from '../lib/numberFormat.js'
import ProductDialog from './ProductDialog.jsx'

// นำเข้าต้นทุนต่อล็อตจากไฟล์ฝ่ายบัญชี: เลือกไฟล์ → ตรวจตัวอย่าง → ยืนยัน
// นำเข้าซ้ำได้: แถวที่เคยนำเข้าแล้วข้าม ไม่ทับล็อตที่แก้ไว้ในระบบ
export default function CostImportDialog({ products, lots, repository, onImported, onClose }) {
  const [plan, setPlan] = useState(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setPlan(null)
    setError(null)
    setReading(true)
    try {
      const { default: readXlsxFile } = await import('read-excel-file/browser')
      const sheets = await readXlsxFile(file)
      const rows = Array.isArray(sheets[0]) ? sheets : (sheets[0]?.data ?? [])
      const { items, error: parseError } = parseCostFile(rows)
      if (parseError) setError(parseError)
      else setPlan(planCostImport(items, products, lots))
    } catch {
      setError('อ่านไฟล์ไม่ได้ กรุณาใช้ไฟล์ Excel (.xlsx)')
    }
    setReading(false)
  }

  const confirm = async () => {
    setSaving(true)
    setError(null)
    const { error: err } = await repository.importCostLots(plan.lots)
    setSaving(false)
    if (err) setError(`นำเข้าไม่สำเร็จ: ${err}`)
    else onImported(plan.lots.length)
  }

  return (
    <ProductDialog open label="นำเข้าไฟล์ต้นทุน" onRequestClose={() => !saving && onClose()} className="product-dialog lots-dialog">
      <div className="panel">
        <div className="panel-head">นำเข้าไฟล์ต้นทุนของฝ่ายบัญชี</div>
        <div className="panel-body lots-body">
          <p className="hint">อ่านเฉพาะรหัส วันที่ เลขล็อต จำนวน และราคา ยังไม่บันทึกจนกว่าจะกดยืนยัน แถวที่เคยนำเข้าแล้วจะข้าม</p>
          <input
            type="file"
            aria-label="ไฟล์ต้นทุน (.xlsx)"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleFile}
            disabled={reading || saving}
          />
          {reading && <p role="status">กำลังอ่านไฟล์…</p>}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}

          {plan && (
            <>
              <div className="stats lots-stats">
                <div className="panel stat">
                  <span>ล็อตใหม่ / สินค้า</span>
                  <b>
                    {formatQuantity(plan.lots.length)} / {formatQuantity(plan.products)}
                  </b>
                </div>
                <div className="panel stat">
                  <span>เคยนำเข้าแล้ว (ข้าม)</span>
                  <b>{formatQuantity(plan.existing)}</b>
                </div>
                <div className={plan.issues.length > 0 ? 'panel stat low' : 'panel stat'}>
                  <span>ไม่นำเข้า</span>
                  <b>{formatQuantity(plan.issues.length)}</b>
                </div>
              </div>

              {plan.issues.length > 0 && (
                <details open>
                  <summary>แถวที่ไม่นำเข้า ({formatQuantity(plan.issues.length)})</summary>
                  <ul className="sub">
                    {groupIssues(plan.issues).map((g) => (
                      <li key={g.key}>
                        <span className="mono">{g.code}</span> {g.name}: {ISSUE_LABEL[g.issue]}{' '}
                        <span className="dim">
                          (แถว {rowRanges(g.rows)}
                          {g.rows.length > 1 && ` รวม ${formatQuantity(g.rows.length)} แถว`})
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {plan.warnings.length > 0 && (
                <details open>
                  <summary>ราคาสองช่องในไฟล์ไม่ตรงกัน ({plan.warnings.length}) นำเข้าด้วยราคา EXP.</summary>
                  <ul className="sub">
                    {plan.warnings.map((x) => (
                      <li key={x.row}>
                        แถว {x.row} <span className="mono">{x.product.sku}</span>: ใช้ {formatUnitCost(x.unitCost)} (ช่องล็อต{' '}
                        {formatUnitCost(x.otherPrice)})
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {plan.lots.length > 0 && (
                <div className="table-wrap lots-preview">
                  <table className="lots-table">
                    <thead>
                      <tr>
                        <th>รหัส</th>
                        <th>วันที่ / ล็อต</th>
                        <th className="num">รับเข้า</th>
                        <th className="num">ทุน/หน่วย</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.lots.map((l) => (
                        <tr key={l.importKey}>
                          <td className="mono">{l.product.sku}</td>
                          <td>
                            {formatThaiDate(l.lotDate)}
                            {l.lotNo && <div className="sub mono">{l.lotNo}</div>}
                          </td>
                          <td className="num">{formatQuantity(l.qty)}</td>
                          <td className="num">{formatUnitCost(l.unitCost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            ยกเลิก
          </button>
          <button type="button" className="btn primary" onClick={confirm} disabled={!plan || plan.lots.length === 0 || saving}>
            {saving ? 'กำลังนำเข้า…' : plan ? `ยืนยันนำเข้า ${formatQuantity(plan.lots.length)} ล็อต` : 'ยืนยันนำเข้า'}
          </button>
        </div>
      </div>
    </ProductDialog>
  )
}
