import { useMemo } from 'react'
import { toIsoDate } from '../lib/dateFormat.js'
import { formatQuantity } from '../lib/numberFormat.js'
import { cellKey } from '../lib/shelf.js'
import { PERIODS, goldenLevels, isGolden, slottingAdvice, topMovers, usageByZone } from '../lib/shelfAnalytics.js'
import { exportFileName, shelfAnalyticsSheets } from '../lib/spreadsheet.js'
import ExportButton from './ExportButton.jsx'

const IDLE_LIMIT = 20

function CellButton({ cell, zone, onOpen, children }) {
  const golden = zone && isGolden(zone, cell.level)
  return (
    <button type="button" className={golden ? 'shelf-code golden' : 'shelf-code'} title={golden ? 'ชั้นหยิบง่าย' : undefined} onClick={() => onOpen(cell)}>
      {children ?? cellKey(cell)}
    </button>
  )
}

// หน้า "วิเคราะห์": การใช้ช่อง / สินค้าเบิกบ่อย / คำแนะนำจัดวาง (ข้อมูลเบิกจาก RPC shelf_movement_stats)
export default function ShelfAnalytics({ zones, cells, placements, products, stats, statsState, statsError, period, onPeriodChange, onOpenCell }) {
  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.code, z])), [zones])
  const usage = useMemo(() => usageByZone(zones, cells, placements), [zones, cells, placements])
  const movers = useMemo(() => topMovers(products, placements, stats), [products, placements, stats])
  const advice = useMemo(() => slottingAdvice({ zones, cells, placements, products, stats }), [zones, cells, placements, products, stats])
  const totalUsed = usage.reduce((sum, u) => sum + u.used, 0)
  const totalCells = usage.reduce((sum, u) => sum + u.total, 0)
  const golden = goldenLevels(Math.max(1, ...zones.map((z) => z.levels)))
  const ready = statsState === 'ready'

  return (
    <div className="shelf-analytics">
      <div className="toolbar">
        <div className="view-tabs" role="group" aria-label="ช่วงเวลา">
          {PERIODS.map((days) => (
            <button key={days} type="button" className="btn sm" aria-pressed={days === period} onClick={() => onPeriodChange(days)}>
              {days} วัน
            </button>
          ))}
        </div>
        <span className="dim grow">
          นับจากรายการเบิกออกในช่วง {period} วันล่าสุด · ชั้นหยิบง่าย = ชั้น {golden.min}–{golden.max}
        </span>
        <ExportButton
          fileName={exportFileName('shelf-analytics', toIsoDate(new Date()))}
          disabled={!ready}
          buildSheet={() => ({ sheets: shelfAnalyticsSheets({ movers, advice, usage, period }, cellKey) })}
        />
      </div>

      {statsState === 'loading' && (
        <p className="empty" role="status">
          กำลังโหลดสถิติการเบิก…
        </p>
      )}
      {statsError && (
        <p className="alert" role="alert">
          โหลดสถิติการเบิกไม่สำเร็จ: {statsError}
        </p>
      )}

      <section className="shelf-analytics-section">
        <h3>การใช้ช่อง</h3>
        <p className="dim">
          รวม {totalUsed}/{totalCells} ช่อง ({totalCells ? Math.round((totalUsed / totalCells) * 100) : 0}%)
        </p>
        <ul className="shelf-usage">
          {usage.map((u) => (
            <li key={u.zone.code}>
              <span className="mono">โซน {u.zone.code}</span>
              <span className="shelf-bar" aria-hidden="true">
                <span style={{ width: `${Math.round(u.ratio * 100)}%` }} />
              </span>
              <span className="num">
                {u.used}/{u.total}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {ready && (
        <>
          <section className="shelf-analytics-section">
            <h3>เบิกบ่อย 10 อันดับ</h3>
            {movers.length === 0 ? (
              <p className="empty">ไม่มีรายการเบิกออกในช่วงนี้</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th className="num">#</th>
                      <th>รหัส</th>
                      <th className="hide-sm">ชื่อสินค้า</th>
                      <th className="num">ครั้ง</th>
                      <th className="num hide-sm">ชิ้น</th>
                      <th>ตำแหน่ง</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movers.map((r, i) => (
                      <tr key={r.product.id}>
                        <td className="num dim">{i + 1}</td>
                        <td className="mono">{r.product.sku}</td>
                        <td className="hide-sm">{r.product.name !== r.product.sku ? r.product.name : ''}</td>
                        <td className="num">
                          <b>{formatQuantity(r.picks)}</b>
                        </td>
                        <td className="num hide-sm">{formatQuantity(r.qty)}</td>
                        <td>
                          {r.placements.length === 0 ? (
                            <span className="shelf-warn">ยังไม่อยู่ในผัง</span>
                          ) : (
                            <div className="shelf-codes">
                              {r.placements.map((p) => (
                                <CellButton key={p.id} cell={p} zone={zoneMap.get(p.zoneCode)} onOpen={onOpenCell} />
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="shelf-analytics-section">
            <h3>คำแนะนำจัดวาง</h3>
            {advice.moveDown.length === 0 && advice.idleGolden.length === 0 && <p className="empty">ยังไม่มีคำแนะนำ สินค้าเบิกบ่อยอยู่ชั้นหยิบง่ายแล้ว</p>}
            {advice.moveDown.length > 0 && (
              <>
                <h4>สินค้าเบิกบ่อยที่อยู่ชั้นหยิบยาก</h4>
                <ul className="shelf-advice">
                  {advice.moveDown.map((m) => (
                    <li key={m.product.id}>
                      <span className="mono">{m.product.sku}</span> <span className="dim">(เบิก {formatQuantity(m.picks)} ครั้ง)</span> อยู่ที่{' '}
                      <CellButton cell={m.from} zone={zoneMap.get(m.from.zoneCode)} onOpen={onOpenCell} />{' '}
                      {m.target ? (
                        <>
                          → ย้ายไปช่องว่าง <CellButton cell={m.target} zone={zoneMap.get(m.target.zoneCode)} onOpen={onOpenCell} />
                        </>
                      ) : m.swapWith ? (
                        <>
                          → สลับกับ <span className="mono">{m.swapWith.product.sku}</span> ที่{' '}
                          <CellButton cell={m.swapWith.placement} zone={zoneMap.get(m.swapWith.placement.zoneCode)} onOpen={onOpenCell} />
                        </>
                      ) : (
                        <span className="dim">— ไม่มีช่องว่างชั้นหยิบง่ายในโซนนี้</span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {advice.idleGolden.length > 0 && (
              <>
                <h4>ไม่มีการเบิกใน {period} วัน แต่อยู่ชั้นหยิบง่าย</h4>
                <div className="shelf-codes">
                  {advice.idleGolden.slice(0, IDLE_LIMIT).map((r) => (
                    <CellButton key={r.placement.id} cell={r.placement} zone={zoneMap.get(r.placement.zoneCode)} onOpen={onOpenCell}>
                      {cellKey(r.placement)} · {r.product.sku}
                    </CellButton>
                  ))}
                  {advice.idleGolden.length > IDLE_LIMIT && <span className="dim">และอีก {advice.idleGolden.length - IDLE_LIMIT} ช่อง (ดูในไฟล์ Excel)</span>}
                </div>
              </>
            )}
          </section>
        </>
      )}
      <p className="hint">กดรหัสช่องเพื่อเปิดในมุมมอง 3D · กรอบเขียว = ชั้นหยิบง่าย</p>
    </div>
  )
}
