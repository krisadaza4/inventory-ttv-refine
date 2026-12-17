import { useEffect, useState } from 'react'
import {
  COST_FILTER,
  COST_SOURCE,
  COST_SOURCE_LABEL,
  NOTE_MAX,
  buildCostRows,
  costsByCategory,
  filterCostRows,
  formatMoney,
  formatUnitCost,
  parseUnitCost,
  sortCostRows,
  summarizeCosts,
} from '../lib/costs.js'
import { readCostPlanSeen, saveCostPlanSeen, shouldShowCostPlan } from '../lib/costPlan.js'
import { formatThaiDateTime, toIsoDate } from '../lib/dateFormat.js'
import { PAGE } from '../lib/menu.js'
import { formatQuantity } from '../lib/numberFormat.js'
import { costCategorySheet, costSheet } from '../lib/spreadsheet.js'
import { searchProducts } from '../lib/stockRules.js'
import { categoryLabel } from '../lib/subcategory.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import CostPlanDialog from './CostPlanDialog.jsx'
import ExportButton from './ExportButton.jsx'
import PageHead from './PageHead.jsx'
import ProductDialog from './ProductDialog.jsx'
import RefreshIcon from './RefreshIcon.jsx'
import SortHead from './SortHead.jsx'

// ตัวเลขเริ่มจากมาก → น้อย รหัสเริ่มจาก ก → ฮ
const firstDir = (key) => (key === 'sku' ? 'asc' : 'desc')

const FILTER_OPTIONS = [
  [COST_FILTER.ALL, 'ทุกสินค้า'],
  [COST_FILTER.WITH, 'มีทุนแล้ว'],
  [COST_FILTER.MISSING, 'ยังไม่มีทุน'],
  [COST_FILTER.MISSING_STOCK, 'ยังไม่มีทุน (มีของ)'],
]

function Stat({ label, value, sub, tone, pressed, onClick }) {
  const className = ['panel stat', onClick && 'stat-btn', tone].filter(Boolean).join(' ')
  const body = (
    <>
      <span>{label}</span>
      <b>{value}</b>
      {sub && <small className="dim">{sub}</small>}
    </>
  )
  return onClick ? (
    <button type="button" className={className} aria-pressed={pressed} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  )
}

const historyText = (h) => {
  if (h.newCost === null) return `ล้างทุน (เดิม ${formatUnitCost(h.oldCost)})`
  if (h.oldCost === null) return `ตั้งทุน ${formatUnitCost(h.newCost)}`
  return `${formatUnitCost(h.oldCost)} → ${formatUnitCost(h.newCost)}`
}

// หน้าต่างกรอก/แก้ทุนของสินค้า 1 รายการ + ประวัติการเปลี่ยนทุน
function CostEditor({ row, repository, onSaved, onClose }) {
  const [costText, setCostText] = useState(row.unitCost === null ? '' : String(row.unitCost))
  const [note, setNote] = useState(row.cost?.note ?? '')
  const [error, setError] = useState(null)
  const [saveError, setSaveError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [history, setHistory] = useState({ state: 'loading', items: [], error: null })
  const { product } = row
  const parsed = parseUnitCost(costText)
  const onHand = Math.max(0, Number(product.onHand) || 0)

  useEffect(() => {
    let active = true
    repository.listCostHistory(product.id).then((r) => {
      if (active) setHistory({ state: r.error ? 'error' : 'ready', items: r.history, error: r.error })
    })
    return () => {
      active = false
    }
  }, [repository, product.id])

  const save = async (e) => {
    e.preventDefault()
    if (parsed.error) {
      setError(parsed.error)
      return
    }
    setBusy(true)
    setSaveError(null)
    const { error: err } = await repository.saveProductCost({ productId: product.id, unitCost: parsed.value, note })
    setBusy(false)
    if (err) setSaveError(err)
    else onSaved()
  }

  const clear = async (answer) => {
    setConfirm(null)
    if (!answer) return
    setBusy(true)
    setSaveError(null)
    const { error: err } = await repository.deleteProductCost(product.id)
    setBusy(false)
    if (err) setSaveError(err)
    else onSaved()
  }

  return (
    <ProductDialog open label={`ราคาทุน ${product.sku}`} onRequestClose={() => !busy && onClose()}>
      <form className="panel cost-editor" onSubmit={save} noValidate>
        <div className="panel-head">
          <span>
            ราคาทุน · <span className="mono">{product.sku}</span>
          </span>
        </div>
        <div className="panel-body">
          {product.name !== product.sku && <p className="dim cost-editor-name">{product.name}</p>}
          {row.cost?.source === COST_SOURCE.EXPRESS && (
            <p className="hint">ทุนนี้มาจาก Express ถ้าบันทึกที่นี่จะเปลี่ยนเป็น "กรอกเอง" และการนำเข้าไฟล์ครั้งถัดไปจะเขียนทับ</p>
          )}
          <div className="form-grid compact">
            <div className="form-row">
              <label htmlFor="cost-unit" className="req">
                ทุน/หน่วย
              </label>
              <div>
                <input
                  id="cost-unit"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="เช่น 260.59"
                  value={costText}
                  onChange={(e) => {
                    setCostText(e.target.value)
                    setError(null)
                  }}
                  aria-invalid={Boolean(error)}
                  autoFocus
                />
                <div className="hint">บาทต่อ{product.unit} ใช้หลักเดียวกับทุนใน Express</div>
                {error && <div className="err">{error}</div>}
              </div>
            </div>
            <div className="form-row">
              <label htmlFor="cost-note">หมายเหตุ</label>
              <div>
                <input
                  id="cost-note"
                  maxLength={NOTE_MAX}
                  placeholder="เช่น ราคาซื้อล่าสุด ใบสั่งซื้อ PO…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>
            <div className="form-row">
              <span className="label">มูลค่า</span>
              <div className="plain">
                {parsed.error ? (
                  <span className="dim">–</span>
                ) : (
                  <>
                    <b>{formatMoney(parsed.value * onHand)}</b> บาท{' '}
                    <span className="dim">
                      ({formatQuantity(onHand)} {product.unit} × {formatUnitCost(parsed.value)})
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {saveError && (
            <p className="alert form-alert" role="alert">
              บันทึกไม่สำเร็จ: {saveError}
            </p>
          )}

          <div className="cost-history">
            <div className="cost-history-head">ประวัติการเปลี่ยนทุน</div>
            {history.state === 'loading' && <p className="dim">กำลังโหลด…</p>}
            {history.state === 'error' && <p className="dim">โหลดประวัติไม่สำเร็จ: {history.error}</p>}
            {history.state === 'ready' && history.items.length === 0 && <p className="dim">ยังไม่มีประวัติ</p>}
            {history.state === 'ready' && history.items.length > 0 && (
              <ul>
                {history.items.map((h) => (
                  <li key={h.id}>
                    <span className="dim">{formatThaiDateTime(h.changedAt)}</span> {historyText(h)}{' '}
                    <span className="dim">· {COST_SOURCE_LABEL[h.source] ?? h.source}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="form-actions">
          {row.cost && (
            <button
              type="button"
              className="btn btn-cancel cost-clear"
              disabled={busy}
              onClick={() =>
                setConfirm({
                  title: 'ล้างราคาทุน',
                  message: `ล้างทุนของ ${product.sku} ให้กลับเป็น "ยังไม่มีทุน"? (ประวัติยังเก็บไว้)`,
                  confirmLabel: 'ล้างทุน',
                  danger: true,
                })
              }
            >
              ล้างทุน
            </button>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            ยกเลิก
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'กำลังบันทึก…' : 'บันทึก'}
          </button>
        </div>
      </form>
      <ConfirmDialog request={confirm} onAnswer={clear} />
    </ProductDialog>
  )
}

// หน้าต้นทุนสินค้า (Developer / MD / ฝ่ายบัญชี): ทุนต่อหน่วย × คงเหลือในระบบนี้ = มูลค่าสต็อก
// ทุนมาจาก Express (นำเข้าไฟล์ รอรูปแบบไฟล์จากฝ่ายบัญชี) หรือกรอกเองรายสินค้า
export default function CostPage({ allProducts, loadState, repository }) {
  const [costs, setCosts] = useState([])
  // 'loading' | 'ready' | 'error'
  const [costState, setCostState] = useState('loading')
  const [costError, setCostError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [filter, setFilter] = useState(COST_FILTER.ALL)
  const [sort, setSort] = useState({ key: 'value', dir: 'desc' })
  const [editing, setEditing] = useState(null)
  // แผนระบบ: เด้งทุกครั้งที่เข้าหน้า จนกว่าจะติ๊ก "ไม่แสดงอีก"
  const [planSeen, setPlanSeen] = useState(() => !shouldShowCostPlan(readCostPlanSeen()))
  const [planOpen, setPlanOpen] = useState(() => shouldShowCostPlan(readCostPlanSeen()))

  useEffect(() => {
    let active = true
    repository.listProductCosts().then(({ costs: loaded, error }) => {
      if (!active) return
      if (error) {
        setCostError(error)
        setCostState('error')
      } else {
        setCosts(loaded)
        setCostState('ready')
      }
    })
    return () => {
      active = false
    }
  }, [repository, attempt])

  const reload = () => {
    setCostState('loading')
    setAttempt((n) => n + 1)
  }

  const products = allProducts.filter((p) => p.active)
  const allRows = buildCostRows(products, costs)
  const summary = summarizeCosts(allRows)
  const groups = costsByCategory(allRows)
  const categories = [...new Set(products.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'))
  const searched = new Set(searchProducts(products, query).map((p) => p.id))
  const rows = filterCostRows(allRows, filter).filter(
    (r) => searched.has(r.product.id) && (!category || r.product.category === category),
  )
  const visible = sortCostRows(rows, sort.key, sort.dir)
  const ready = costState === 'ready' && loadState === 'ready'
  const lastUpdate = costs.reduce((latest, c) => (c.updatedAt > latest ? c.updatedAt : latest), '')

  const sortBy = (key) =>
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: firstDir(key) },
    )
  const showFilter = (next) => setFilter((current) => (current === next ? COST_FILTER.ALL : next))

  return (
    <>
      <PageHead
        page={PAGE.COST}
        actions={
          <div className="head-actions">
            <button type="button" className="btn" onClick={() => setPlanOpen(true)}>
              ⓘ แผนระบบ
            </button>
            <button type="button" className="btn" disabled title="รอรูปแบบไฟล์ราคาทุนจากฝ่ายบัญชี">
              นำเข้าจาก Express (เร็ว ๆ นี้)
            </button>
            <ExportButton
              fileName={`inventory-cost-${toIsoDate(new Date())}.xlsx`}
              buildSheet={() => ({
                sheets: [
                  { data: costSheet(visible), sheet: 'ต้นทุนสินค้า', stickyRowsCount: 1 },
                  { data: costCategorySheet(groups), sheet: 'แยกตามหมวดหมู่', stickyRowsCount: 1 },
                ],
              })}
              disabled={!ready || visible.length === 0}
            />
            <button type="button" className="btn btn-icon" onClick={reload} disabled={costState === 'loading'}>
              <RefreshIcon />
              รีเฟรช
            </button>
          </div>
        }
      />

      <p className="cost-note dim">
        🔒 เห็นเฉพาะ Developer, กรรมการผู้จัดการ และฝ่ายบัญชี · มูลค่า = คงเหลือในระบบนี้ × ทุนต่อหน่วย
        {lastUpdate && ` · แก้ทุนล่าสุด ${formatThaiDateTime(lastUpdate)}`}
      </p>

      {costState === 'error' && (
        <p className="alert" role="alert">
          โหลดราคาทุนไม่สำเร็จ: {costError}
        </p>
      )}

      <div className="stats cost-stats">
        <Stat label="มูลค่าคงเหลือ (บาท)" value={ready ? formatMoney(summary.stockValue) : '…'} />
        <Stat label="มูลค่ารอซ่อม (บาท)" value={ready ? formatMoney(summary.repairValue) : '…'} />
        <Stat
          label="มีทุนแล้ว"
          value={ready ? `${formatQuantity(summary.withCost)} / ${formatQuantity(summary.count)}` : '…'}
          pressed={filter === COST_FILTER.WITH}
          onClick={() => showFilter(COST_FILTER.WITH)}
        />
        <Stat
          label="ยังไม่มีทุน"
          value={ready ? formatQuantity(summary.missing) : '…'}
          sub={ready ? `มีของในคลัง ${formatQuantity(summary.missingWithStock)} รายการ` : null}
          tone={summary.missingWithStock > 0 ? 'low' : undefined}
          pressed={filter === COST_FILTER.MISSING_STOCK}
          onClick={() => showFilter(COST_FILTER.MISSING_STOCK)}
        />
      </div>

      {ready && (
        <details className="panel cost-groups">
          <summary>มูลค่าแยกตามหมวดหมู่ ({groups.length} หมวด)</summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>หมวดหมู่</th>
                  <th className="num">สินค้า</th>
                  <th className="num">มีทุนแล้ว</th>
                  <th className="num">มูลค่าคงเหลือ</th>
                  <th className="num">มูลค่ารอซ่อม</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.category}>
                    <td>{g.category}</td>
                    <td className="num">{formatQuantity(g.count)}</td>
                    <td className="num">{formatQuantity(g.withCost)}</td>
                    <td className="num">
                      <b>{formatMoney(g.stockValue)}</b>
                    </td>
                    <td className="num">{formatMoney(g.repairValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <div className="panel">
        <div className="toolbar">
          <input
            type="search"
            className="grow"
            placeholder="ค้นหาชื่อ / รหัส / บาร์โค้ด"
            aria-label="ค้นหาสินค้า"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select aria-label="หมวดหมู่" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">ทุกหมวดหมู่</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select aria-label="สถานะทุน" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {FILTER_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        {(costState === 'loading' || loadState === 'loading') && (
          <p className="empty" role="status">
            กำลังโหลดราคาทุน…
          </p>
        )}
        {ready && visible.length === 0 && <p className="empty dim">ไม่พบสินค้า</p>}

        {ready && visible.length > 0 && (
          <div className="table-wrap">
            <table className="cost-table">
              <thead>
                <tr>
                  <SortHead sortKey="sku" sort={sort} onSort={sortBy}>
                    รหัส
                  </SortHead>
                  <th className="hide-sm">หมวดหมู่</th>
                  <SortHead sortKey="unitCost" sort={sort} onSort={sortBy} className="num">
                    ทุน/หน่วย
                  </SortHead>
                  <SortHead sortKey="onHand" sort={sort} onSort={sortBy} className="num">
                    คงเหลือ
                  </SortHead>
                  <SortHead sortKey="value" sort={sort} onSort={sortBy} className="num">
                    มูลค่า
                  </SortHead>
                  <SortHead sortKey="repairValue" sort={sort} onSort={sortBy} className="num hide-sm">
                    มูลค่ารอซ่อม
                  </SortHead>
                  {/* ไม่ใช้ .sr-only (absolute) ในตาราง: หลุดกรอบเลื่อนของตารางแล้วทำให้หน้ามือถือกว้างเกินจอ */}
                  <th className="cost-action-col" aria-label="แก้ไข" />
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.product.id}>
                    <td>
                      <span className="mono">{r.product.sku}</span>
                      {r.product.name !== r.product.sku && <div className="sub">{r.product.name}</div>}
                    </td>
                    <td className="hide-sm">{categoryLabel(r.product)}</td>
                    <td className="num">
                      {r.unitCost === null ? (
                        <span className="dim">ยังไม่มีทุน</span>
                      ) : (
                        <>
                          <b>{formatUnitCost(r.unitCost)}</b>
                          <div className={`cost-source ${r.cost.source}`}>{COST_SOURCE_LABEL[r.cost.source] ?? r.cost.source}</div>
                        </>
                      )}
                    </td>
                    <td className="num">
                      {formatQuantity(r.product.onHand)} <span className="dim">{r.product.unit}</span>
                    </td>
                    <td className="num">{r.value === null ? <span className="dim">–</span> : <b>{formatMoney(r.value)}</b>}</td>
                    <td className="num hide-sm">
                      {r.repairValue === null || Number(r.product.repairQty) <= 0 ? (
                        <span className="dim">–</span>
                      ) : (
                        formatMoney(r.repairValue)
                      )}
                    </td>
                    <td className="cost-action-col">
                      <button type="button" className="btn cost-edit-btn" onClick={() => setEditing(r.product.id)}>
                        {r.cost ? 'แก้ไข' : 'กรอกทุน'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="table-foot">
              {formatQuantity(visible.length)} รายการ · มูลค่ารวม{' '}
              {formatMoney(visible.reduce((sum, r) => sum + (r.value ?? 0), 0))} บาท
            </div>
          </div>
        )}
      </div>

      {planOpen && (
        <CostPlanDialog
          open
          seen={planSeen}
          onClose={(hide) => {
            saveCostPlanSeen(hide)
            setPlanSeen(hide)
            setPlanOpen(false)
          }}
        />
      )}

      {editing && allRows.some((r) => r.product.id === editing) && (
        <CostEditor
          row={allRows.find((r) => r.product.id === editing)}
          repository={repository}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
    </>
  )
}
