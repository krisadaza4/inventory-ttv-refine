import { useEffect, useState } from 'react'
import { formatThaiDate, toIsoDate } from '../lib/dateFormat.js'
import { normalizeRange, rangeFileSuffix } from '../lib/dateRange.js'
import { PAGE } from '../lib/menu.js'
import {
  MONTH_LABELS,
  STOCK_SORT_KEYS,
  SYSTEM_SALES_FROM,
  buildIssueRows,
  buildSalesRows,
  mergeIssueSales,
  rangeDays,
  salesYears,
  sortIssueRows,
  sortSalesRows,
  toBuddhistYear,
} from '../lib/monthlySales.js'
import { formatQuantity } from '../lib/numberFormat.js'
import { issueRangeSheet, monthlySalesSheet } from '../lib/spreadsheet.js'
import { MOVEMENT_TYPE, filterProducts, getStockStatus, listCategories, searchProducts, totalQty } from '../lib/stockRules.js'
import CategoryMenu from './CategoryMenu.jsx'
import ExportButton from './ExportButton.jsx'
import PageHead from './PageHead.jsx'
import ProductThumb from './ProductThumb.jsx'
import RefreshIcon from './RefreshIcon.jsx'
import SortHead from './SortHead.jsx'
import ThaiDateInput from './ThaiDateInput.jsx'

// คลิกหัวคอลัมน์เพื่อเรียง: ตัวเลขเริ่มจากมาก → น้อย รหัสเริ่มจาก ก → ฮ
const firstDir = (key) => (key === 'sku' ? 'asc' : 'desc')

// สต็อกปัจจุบัน (คงเหลือ / รอซ่อม / ยอดรวม) ต่อจากรหัส แบบหน้าสินค้าคงคลัง ใช้ทั้งสองตารางของหน้านี้
function StockHeads({ sort, onSort }) {
  return (
    <>
      <SortHead sortKey="onHand" sort={sort} onSort={onSort} className="num col-stock" title="ของดีพร้อมขายตอนนี้ (ไม่รวมรอซ่อม)">
        คงเหลือ
      </SortHead>
      <SortHead sortKey="repairQty" sort={sort} onSort={onSort} className="num stock-now">
        รอซ่อม
      </SortHead>
      <SortHead sortKey="stockTotal" sort={sort} onSort={onSort} className="num stock-now stock-end" title="คงเหลือ (พร้อมใช้) + รอซ่อม">
        ยอดรวม
      </SortHead>
    </>
  )
}

function StockCells({ product }) {
  return (
    <>
      <td className={`num col-stock stock-${getStockStatus(product.onHand, product.reorderPoint)}`}>
        <b>{formatQuantity(product.onHand)}</b>
      </td>
      <td className="num stock-now">{product.repairQty > 0 ? formatQuantity(product.repairQty) : '–'}</td>
      <td className="num stock-now stock-end">{formatQuantity(totalQty(product))}</td>
    </>
  )
}

function rangeText({ from, to }) {
  if (from && to) return from === to ? formatThaiDate(from) : `${formatThaiDate(from)} – ${formatThaiDate(to)}`
  if (from) return `ตั้งแต่ ${formatThaiDate(from)}`
  return `ถึง ${formatThaiDate(to)}`
}

// หน้ายอดขายรายเดือน: ตาราง สินค้า × 12 เดือน ถึง พ.ย. 2569 จากไฟล์สต็อกของร้าน ตั้งแต่ ธ.ค. 2569 จากยอดเบิกออกในระบบ
// เลือกช่วงวันที่ = เปลี่ยนเป็นยอดเบิกออกที่บันทึกในระบบช่วงนั้น (ไฟล์ร้านมีแค่ยอดรายเดือน กรองรายวันไม่ได้)
export default function MonthlySalesPage({ allProducts, imageUrls, loadState, repository }) {
  const [sales, setSales] = useState([])
  // 'loading' | 'ready' | 'error'
  const [salesState, setSalesState] = useState('loading')
  const [salesError, setSalesError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [year, setYear] = useState(null)
  const [query, setQuery] = useState('')
  // ตัวกรองหมวดหมู่ / หมวดย่อย แบบหน้าสินค้าคงคลัง ('' = ทั้งหมด)
  const [filter, setFilter] = useState({ category: '', subcategory: '' })
  const [sort, setSort] = useState({ key: 'total', dir: 'desc' })
  // ช่วงวันที่ ('YYYY-MM-DD' ว่างทั้งคู่ = ตารางรายเดือนจากไฟล์ร้าน)
  const [range, setRange] = useState({ from: '', to: '' })
  // ผลโหลดเบิกออกผูกกับช่วงที่ใช้โหลด ช่วงเปลี่ยน = กำลังโหลด
  const [issues, setIssues] = useState({ key: null, movements: [], error: null })
  const byRange = Boolean(range.from || range.to)
  const shownProducts = filterProducts(searchProducts(allProducts, query), filter)
  const issueKey = JSON.stringify([range.from, range.to, attempt])

  useEffect(() => {
    let active = true
    Promise.all([
      repository.listMonthlySales(),
      repository.listAllMovements({ type: MOVEMENT_TYPE.OUT, dateFrom: SYSTEM_SALES_FROM }),
    ]).then(([sheet, issued]) => {
      if (!active) return
      const error = sheet.error || issued.error
      if (error) {
        setSalesError(error)
        setSalesState('error')
      } else {
        setSales(mergeIssueSales(sheet.sales, issued.movements))
        setSalesState('ready')
      }
    })
    return () => {
      active = false
    }
  }, [repository, attempt])

  useEffect(() => {
    if (!byRange) return undefined
    let active = true
    repository
      .listAllMovements({ type: MOVEMENT_TYPE.OUT, dateFrom: range.from, dateTo: range.to })
      .then((r) => {
        if (active) setIssues({ key: issueKey, movements: r.error ? [] : r.movements, error: r.error })
      })
    return () => {
      active = false
    }
  }, [repository, byRange, range.from, range.to, issueKey])

  const issueState = issues.key !== issueKey ? 'loading' : issues.error ? 'error' : 'ready'
  const issueRows = byRange ? buildIssueRows(shownProducts, issues.movements, range) : []
  const issueSortKey = ['sku', 'total', 'count', 'perDay', ...STOCK_SORT_KEYS].includes(sort.key) ? sort.key : 'total'
  const issueVisible = sortIssueRows(issueRows, issueSortKey, sort.dir)
  const issueReady = issueState === 'ready' && loadState === 'ready'
  const days = rangeDays(range)
  const changeRange = (next) => setRange(normalizeRange(next))

  const years = salesYears(sales)
  const shownYear = years.includes(year) ? year : (years[0] ?? null)
  // ตารางนี้แสดงสินค้าที่ปิดใช้งานด้วย (ยอดขายในอดีตยังมีความหมาย)
  const rows = shownYear === null ? [] : buildSalesRows(shownProducts, sales, shownYear)
  // คีย์ของตารางเบิกออก (จำนวนครั้ง / เฉลี่ยต่อวัน) ไม่มีในตารางรายเดือน ใช้ยอดรวมแทน
  const salesSortKey = ['count', 'perDay'].includes(sort.key) ? 'total' : sort.key
  const visible = sortSalesRows(rows, salesSortKey, sort.dir)
  const ready = salesState === 'ready' && loadState === 'ready'

  const sortBy = (key) =>
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: firstDir(key) },
    )

  return (
    <>
      <PageHead
        page={PAGE.SALES}
        actions={
          <div className="head-actions">
            {byRange ? (
              <ExportButton
                fileName={`inventory-issues${rangeFileSuffix(range)}-${toIsoDate(new Date())}.xlsx`}
                sheetName="ยอดเบิกออก"
                buildSheet={() => ({ sheetData: issueRangeSheet(issueVisible) })}
                disabled={!issueReady || issueVisible.length === 0}
              />
            ) : (
              <ExportButton
                fileName={`inventory-sales-${shownYear ? toBuddhistYear(shownYear) : ''}-${toIsoDate(new Date())}.xlsx`}
                sheetName={`ยอดขาย ${shownYear ? toBuddhistYear(shownYear) : ''}`}
                buildSheet={() => ({ sheetData: monthlySalesSheet(visible) })}
                disabled={!ready || visible.length === 0}
              />
            )}
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => {
                setSalesState('loading')
                setAttempt((n) => n + 1)
              }}
              disabled={byRange ? issueState === 'loading' : salesState === 'loading'}
            >
              <RefreshIcon />
              รีเฟรช
            </button>
          </div>
        }
      />

      <div className="panel">
        <div className="toolbar">
          <input
            type="search"
            className="grow"
            placeholder="ค้นหาชื่อ / รหัส"
            aria-label="ค้นหาสินค้า"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <CategoryMenu
            products={allProducts}
            categories={listCategories(allProducts)}
            category={filter.category}
            subcategory={filter.subcategory}
            onChange={(category, subcategory) => setFilter({ category, subcategory })}
          />
          <div className="date-field">
            <span>ตั้งแต่</span>
            <ThaiDateInput
              ariaLabel="ตั้งแต่วันที่"
              placeholder="ไม่จำกัด"
              clearable
              value={range.from}
              max={range.to || undefined}
              onChange={(from) => changeRange({ ...range, from })}
            />
          </div>
          <div className="date-field">
            <span>ถึง</span>
            <ThaiDateInput
              ariaLabel="ถึงวันที่"
              placeholder="ไม่จำกัด"
              clearable
              value={range.to}
              min={range.from || undefined}
              onChange={(to) => changeRange({ ...range, to })}
            />
          </div>
          {byRange ? (
            <button type="button" className="btn" onClick={() => changeRange({ from: '', to: '' })}>
              กลับไปดูรายเดือน
            </button>
          ) : (
          <select
            aria-label="เลือกปี"
            value={shownYear ?? ''}
            onChange={(e) => setYear(Number(e.target.value))}
            disabled={years.length === 0}
          >
            {years.length === 0 && <option value="">ไม่มีข้อมูล</option>}
            {years.map((y) => (
              <option key={y} value={y}>
                ปี {toBuddhistYear(y)}
              </option>
            ))}
          </select>
          )}
        </div>

        {byRange && (
          <>
            <p className="range-note dim">
              ยอดเบิกออกที่บันทึกในระบบ · {rangeText(range)}
              {days ? ` (${days} วัน)` : ''} · ไม่ใช่ยอดจากไฟล์ของร้าน
            </p>
            {issueState === 'loading' && (
              <p className="empty" role="status">
                กำลังโหลดยอดเบิกออก…
              </p>
            )}
            {issueState === 'error' && (
              <p className="empty alert" role="alert">
                โหลดยอดเบิกออกไม่สำเร็จ: {issues.error}
              </p>
            )}
            {issueReady && issueVisible.length === 0 && <p className="empty dim">ไม่มีการเบิกออกในช่วงนี้</p>}
            {issueReady && issueVisible.length > 0 && (
              <div className="table-wrap sales-wrap">
                <table className="sales-table issue-range">
                  <thead>
                    <tr>
                      <th className="thumb-col">รูป</th>
                      <SortHead sortKey="sku" sort={sort} onSort={sortBy}>
                        รหัส
                      </SortHead>
                      <StockHeads sort={sort} onSort={sortBy} />
                      <SortHead sortKey="total" sort={{ ...sort, key: issueSortKey }} onSort={sortBy} className="num">
                        เบิกออก
                      </SortHead>
                      <SortHead sortKey="count" sort={{ ...sort, key: issueSortKey }} onSort={sortBy} className="num">
                        จำนวนครั้ง
                      </SortHead>
                      {days && (
                        <SortHead sortKey="perDay" sort={sort} onSort={sortBy} className="num">
                          เฉลี่ย/วัน
                        </SortHead>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {issueVisible.map((r) => (
                      <tr key={r.product.id}>
                        <td className="thumb-col">
                          <ProductThumb url={imageUrls[r.product.imagePath]} name={r.product.name} size="row" />
                        </td>
                        <td>
                          <span className="mono sku-fit" style={{ '--len': r.product.sku.length }}>
                            {r.product.sku}
                          </span>
                          {r.product.name !== r.product.sku && <div className="sub">{r.product.name}</div>}
                        </td>
                        <StockCells product={r.product} />
                        <td className="num">
                          <b>{formatQuantity(r.total)}</b> <span className="dim">{r.product.unit}</span>
                        </td>
                        <td className="num">{formatQuantity(r.count)}</td>
                        {days && <td className="num">{formatQuantity(r.perDay)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="table-foot">
                  {issueVisible.length} รายการ · เบิกออกรวม{' '}
                  {formatQuantity(issueVisible.reduce((sum, r) => sum + r.total, 0))}
                  {days ? ' · เฉลี่ย/วัน = เบิกออก ÷ จำนวนวันในช่วง' : ''}
                </div>
              </div>
            )}
          </>
        )}

        {!byRange && (salesState === 'loading' || loadState === 'loading') && (
          <p className="empty" role="status">
            กำลังโหลดยอดขาย…
          </p>
        )}
        {!byRange && salesState === 'error' && (
          <p className="empty alert" role="alert">
            โหลดยอดขายไม่สำเร็จ: {salesError}
          </p>
        )}
        {!byRange && ready && years.length === 0 && (
          <p className="empty dim">ยังไม่มียอดขาย นำเข้าไฟล์สต็อกได้ที่หน้าจัดการสินค้า (ปุ่ม "นำเข้าไฟล์สต็อก")</p>
        )}
        {!byRange && ready && years.length > 0 && visible.length === 0 && <p className="empty dim">ไม่พบสินค้า</p>}

        {!byRange && ready && visible.length > 0 && (
          <div className="table-wrap sales-wrap">
            <table className="sales-table">
              <thead>
                <tr>
                  <th className="thumb-col">รูป</th>
                  <SortHead sortKey="sku" sort={sort} onSort={sortBy}>รหัส</SortHead>
                  <StockHeads sort={sort} onSort={sortBy} />
                  {MONTH_LABELS.map((label, i) => (
                    <SortHead key={label} sortKey={`m${i + 1}`} sort={sort} onSort={sortBy} className="num">
                      {label}
                    </SortHead>
                  ))}
                  <SortHead sortKey="total" sort={sort} onSort={sortBy} className="num">
                    รวม
                  </SortHead>
                  <SortHead sortKey="average" sort={sort} onSort={sortBy} className="num">
                    เฉลี่ย/เดือน
                  </SortHead>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.product.id}>
                    <td className="thumb-col">
                      <ProductThumb url={imageUrls[r.product.imagePath]} name={r.product.name} size="row" />
                    </td>
                    <td>
                      {/* --len: CSS ลดขนาดอักษรเฉพาะรหัสที่ยาวเกินช่อง */}
                      <span className="mono sku-fit" style={{ '--len': r.product.sku.length }}>
                        {r.product.sku}
                      </span>
                      {r.product.name !== r.product.sku && <div className="sub">{r.product.name}</div>}
                    </td>
                    <StockCells product={r.product} />
                    {r.months.map((q, i) => (
                      <td key={i} className="num">
                        {q === null ? <span className="dim">–</span> : formatQuantity(q)}
                      </td>
                    ))}
                    <td className="num">
                      <b>{formatQuantity(r.total)}</b>
                    </td>
                    <td className="num">{formatQuantity(r.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="table-foot">
              {visible.length} รายการ · ปี {toBuddhistYear(shownYear)} · ตั้งแต่ ธ.ค. 2569 ใช้ยอดเบิกออกในระบบ (ก่อนหน้านั้นจากไฟล์ของร้าน) ·
              เฉลี่ย/เดือน = รวม ÷ 12
            </div>
          </div>
        )}
      </div>
    </>
  )
}
