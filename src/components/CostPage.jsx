import { useEffect, useState } from 'react'
import {
  COST_FILTER,
  buildCostRows,
  costsByCategory,
  filterCostRows,
  formatMoney,
  formatUnitCost,
  sortCostRows,
  summarizeCosts,
} from '../lib/costs.js'
import { readCostPlanSeen, saveCostPlanSeen, shouldShowCostPlan } from '../lib/costPlan.js'
import { formatThaiDateTime, toIsoDate } from '../lib/dateFormat.js'
import { PAGE } from '../lib/menu.js'
import { formatQuantity } from '../lib/numberFormat.js'
import { costCategorySheet, costLotsSheet, costSheet } from '../lib/spreadsheet.js'
import { searchProducts } from '../lib/stockRules.js'
import { categoryLabel } from '../lib/subcategory.js'
import CostImportDialog from './CostImportDialog.jsx'
import CostLotsDialog from './CostLotsDialog.jsx'
import CostPlanDialog from './CostPlanDialog.jsx'
import ExportButton from './ExportButton.jsx'
import PageHead from './PageHead.jsx'
import RefreshIcon from './RefreshIcon.jsx'
import SortHead from './SortHead.jsx'

// ตัวเลขเริ่มจากมาก → น้อย รหัสเริ่มจาก ก → ฮ
const firstDir = (key) => (key === 'sku' ? 'asc' : 'desc')

const FILTER_OPTIONS = [
  [COST_FILTER.ALL, 'ทุกสินค้า'],
  [COST_FILTER.WITH, 'มีทุนแล้ว'],
  [COST_FILTER.MULTI, 'เหลือหลายล็อต'],
  [COST_FILTER.ESTIMATED, 'ของเกินจำนวนรับเข้า'],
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

// หน้าต้นทุนสินค้า (Developer / MD / ฝ่ายบัญชี): คงเหลือในระบบนี้ แบ่งตามล็อตแบบเข้าก่อนออกก่อน × ราคาของแต่ละล็อต
// ล็อตมาจากไฟล์ของฝ่ายบัญชี หรือกรอกเองรายสินค้า
export default function CostPage({ allProducts, loadState, repository }) {
  const [lots, setLots] = useState([])
  // 'loading' | 'ready' | 'error'
  const [costState, setCostState] = useState('loading')
  const [costError, setCostError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [filter, setFilter] = useState(COST_FILTER.ALL)
  const [sort, setSort] = useState({ key: 'value', dir: 'desc' })
  const [editing, setEditing] = useState(null)
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState(null)
  // แผนระบบ: เด้งทุกครั้งที่เข้าหน้า จนกว่าจะติ๊ก "ไม่แสดงอีก"
  const [planSeen, setPlanSeen] = useState(() => !shouldShowCostPlan(readCostPlanSeen()))
  const [planOpen, setPlanOpen] = useState(() => shouldShowCostPlan(readCostPlanSeen()))

  useEffect(() => {
    let active = true
    repository.listCostLots().then(({ lots: loaded, error }) => {
      if (!active) return
      if (error) {
        setCostError(error)
        setCostState('error')
      } else {
        setLots(loaded)
        setCostError(null)
        setCostState('ready')
      }
    })
    return () => {
      active = false
    }
  }, [repository, attempt])

  // แก้ล็อตแล้วโหลดใหม่เงียบ ๆ (ตารางและหน้าต่างไม่หาย)
  const refresh = () => setAttempt((n) => n + 1)
  const reload = () => {
    setCostState('loading')
    setNotice(null)
    refresh()
  }

  const products = allProducts.filter((p) => p.active)
  const allRows = buildCostRows(products, lots)
  const summary = summarizeCosts(allRows)
  const groups = costsByCategory(allRows)
  const categories = [...new Set(products.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'))
  const searched = new Set(searchProducts(products, query).map((p) => p.id))
  const rows = filterCostRows(allRows, filter).filter(
    (r) => searched.has(r.product.id) && (!category || r.product.category === category),
  )
  const visible = sortCostRows(rows, sort.key, sort.dir)
  const ready = costState === 'ready' && loadState === 'ready'
  const lastUpdate = lots.reduce((latest, l) => (l.updatedAt > latest ? l.updatedAt : latest), '')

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
            <button type="button" className="btn" disabled={!ready} onClick={() => setImporting(true)}>
              นำเข้าไฟล์ต้นทุน
            </button>
            <ExportButton
              fileName={`inventory-cost-${toIsoDate(new Date())}.xlsx`}
              buildSheet={() => ({
                sheets: [
                  { data: costSheet(visible), sheet: 'ต้นทุนสินค้า', stickyRowsCount: 1 },
                  { data: costLotsSheet(visible), sheet: 'รายล็อต', stickyRowsCount: 1 },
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
        🔒 เห็นเฉพาะ Developer, กรรมการผู้จัดการ และฝ่ายบัญชี · มูลค่า = คงเหลือในระบบนี้ × ราคาของแต่ละล็อต (เข้าก่อนออกก่อน)
        {lastUpdate && ` · แก้ทุนล่าสุด ${formatThaiDateTime(lastUpdate)}`}
      </p>

      {costState === 'error' && (
        <p className="alert" role="alert">
          โหลดราคาทุนไม่สำเร็จ: {costError}
        </p>
      )}

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <div className="stats cost-stats">
        <Stat
          label="มูลค่าคงเหลือ (บาท)"
          value={ready ? formatMoney(summary.stockValue) : '…'}
          sub={ready && summary.estimated > 0 ? `มีราคาประมาณ ${formatQuantity(summary.estimated)} รายการ` : null}
        />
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
                      {r.hasCost ? (
                        <>
                          <b>
                            {r.minCost === r.maxCost
                              ? formatUnitCost(r.maxCost)
                              : `${formatUnitCost(r.minCost)} – ${formatUnitCost(r.maxCost)}`}
                          </b>
                          {r.liveLots > 1 && <div className="cost-source">เหลือ {r.liveLots} ล็อต</div>}
                          {r.extraQty > 0 && (
                            <div className="cost-source estimated" title="ของในระบบมากกว่าจำนวนที่รับเข้าทุกล็อต ส่วนที่เกินใช้ราคาเฉลี่ยไปก่อน">
                              เกินล็อต {formatQuantity(r.extraQty)}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="dim">ยังไม่มีทุน</span>
                      )}
                    </td>
                    <td className="num">
                      {formatQuantity(r.product.onHand)} <span className="dim">{r.product.unit}</span>
                    </td>
                    <td className="num">{r.value === null ? <span className="dim">–</span> : <b>{`${r.extraQty > 0 ? '≈ ' : ''}${formatMoney(r.value)}`}</b>}</td>
                    <td className="num hide-sm">
                      {r.repairValue === null || Number(r.product.repairQty) <= 0 ? (
                        <span className="dim">–</span>
                      ) : (
                        formatMoney(r.repairValue)
                      )}
                    </td>
                    <td className="cost-action-col">
                      <button type="button" className="btn cost-edit-btn" onClick={() => setEditing(r.product.id)}>
                        {r.hasCost ? 'ดูล็อต' : 'เพิ่มล็อต'}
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
        <CostLotsDialog
          key={editing}
          row={allRows.find((r) => r.product.id === editing)}
          repository={repository}
          onClose={() => setEditing(null)}
          onChanged={refresh}
        />
      )}

      {importing && (
        <CostImportDialog
          products={products}
          lots={lots}
          repository={repository}
          onClose={() => setImporting(false)}
          onImported={(count) => {
            setImporting(false)
            setNotice(`นำเข้าแล้ว ${formatQuantity(count)} ล็อต`)
            refresh()
          }}
        />
      )}
    </>
  )
}
