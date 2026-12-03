import { formatQuantity } from '../lib/numberFormat.js'
import { cellKey } from '../lib/shelf.js'

// ตาราง "สรุปทั้งหมด": สินค้าในผัง ยอดในระบบเทียบยอดในผัง กดรหัสช่องเพื่อเปิดในผัง
export default function ShelfSummary({ rows, cellMap, onOpenCell }) {
  if (rows.length === 0) return <p className="empty">ยังไม่มีสินค้าในผัง{' '}(หรือไม่ตรงกับคำค้น)</p>
  const mismatched = rows.filter((r) => r.gap !== null && r.gap !== 0).length
  const cells = rows.reduce((sum, r) => sum + r.placements.length, 0)
  return (
    <div className="table-wrap">
      <table className="shelf-summary">
        <thead>
          <tr>
            <th>รหัส</th>
            <th className="hide-sm">ชื่อสินค้า</th>
            <th className="num">คงเหลือในระบบ</th>
            <th className="num">รวมในผัง</th>
            <th className="num hide-sm">จำนวนช่อง</th>
            <th>ตำแหน่ง</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.product.id}>
              <td className="mono">{r.product.sku}</td>
              <td className="hide-sm">{r.product.name !== r.product.sku ? r.product.name : ''}</td>
              <td className="num">
                {formatQuantity(r.product.onHand)} <span className="dim">{r.product.unit}</span>
              </td>
              <td className="num">
                {r.placed === null ? (
                  <span className="dim">ไม่ระบุ</span>
                ) : (
                  <>
                    <b>{formatQuantity(r.placed)}</b>
                    {r.gap !== 0 && (
                      <div className="shelf-warn" title="ผลรวมในผังไม่เท่ากับคงเหลือในระบบ">
                        ต่าง {formatQuantity(r.gap, { signed: true })}
                      </div>
                    )}
                  </>
                )}
              </td>
              <td className="num hide-sm">{r.placements.length}</td>
              <td>
                <div className="shelf-codes">
                  {r.placements.map((p) => {
                    const key = cellKey(p)
                    const label = cellMap.get(key)?.label
                    return (
                      <button key={p.id} type="button" className="shelf-code" onClick={() => onOpenCell(p)} title={label ? `${key} (${label})` : key}>
                        {label || key}
                        {p.qty !== null && <span className="dim"> ({formatQuantity(p.qty)})</span>}
                      </button>
                    )
                  })}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={6}>
              รวม {rows.length} รายการ · {cells} ช่อง{mismatched > 0 && <span className="shelf-warn"> · ยอดในผังไม่ตรงกับระบบ {mismatched} รายการ</span>}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
