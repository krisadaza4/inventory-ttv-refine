import { formatQuantity } from '../lib/numberFormat.js'
import { MOVEMENT_TYPE, getStockStatus, totalQty } from '../lib/stockRules.js'
import ProductThumb from './ProductThumb.jsx'
import { cellKey } from '../lib/shelf.js'
import SortHead from './SortHead.jsx'
import StockBadge from './StockBadge.jsx'
import { categoryLabel } from '../lib/subcategory.js'

// บรรทัด "ที่เก็บ": ตำแหน่งในผังก่อน ไม่มีในผังแสดงค่า location เดิม
function ShelfLocation({ product, placements, onOpenShelf }) {
  if (!placements?.length) return product.location ? <div className="sub">ที่เก็บ: {product.location}</div> : null
  return (
    <div className="sub shelf-codes">
      ที่เก็บ:
      {placements.map((pl) =>
        onOpenShelf ? (
          <button key={pl.id} type="button" className="shelf-code" title="เปิดในผังชั้นวาง" onClick={() => onOpenShelf(pl)}>
            {cellKey(pl)}
          </button>
        ) : (
          <span key={pl.id} className="shelf-code">
            {cellKey(pl)}
          </span>
        ),
      )}
    </div>
  )
}

// ตารางสินค้าคงคลัง (เรียงมาแล้วจากหน้าที่เรียกใช้ กดหัวคอลัมน์เพื่อเปลี่ยนการเรียง) hide-sm = ซ่อนบนมือถือ
// onMove ไม่ส่งมา = ดูอย่างเดียว (MD และแผนกต่าง ๆ) ไม่แสดงปุ่มรับเข้า/เบิกออก
// placementsByProduct (ไม่ส่ง = ไม่แสดง) = ตำแหน่งในผังชั้นวาง กดแล้ว onOpenShelf เปิดผังที่ช่องนั้น
export default function ProductTable({ products, imageUrls, onMove, sort, onSort, placementsByProduct, onOpenShelf }) {
  const head = { sort, onSort }
  return (
    <div className="table-wrap">
      <table className="product-table">
        <thead>
          <tr>
            <th className="thumb-col">รูป</th>
            <SortHead sortKey="sku" className="hide-sm" {...head}>
              รหัส
            </SortHead>
            <SortHead sortKey="name" className="col-name" {...head}>
              <span className="show-sm">รหัส / </span>ชื่อสินค้า
            </SortHead>
            <SortHead sortKey="category" className="hide-sm col-category" {...head}>
              หมวดหมู่
            </SortHead>
            <SortHead sortKey="onHand" className="num col-stock" title="ของดีพร้อมขาย (ไม่รวมรอซ่อม)" {...head}>
              คงเหลือ
            </SortHead>
            <SortHead
              sortKey="repairQty"
              className="num hide-sm"
              title="สินค้ารอซ่อม (ไม่นับในคงเหลือ เบิกไม่ได้)"
              {...head}
            >
              รอซ่อม
            </SortHead>
            <SortHead sortKey="total" className="num hide-sm" title="คงเหลือ (พร้อมใช้) + รอซ่อม" {...head}>
              ยอดรวม
            </SortHead>
            <th className="hide-sm">หน่วย</th>
            <SortHead sortKey="reorderPoint" className="num hide-sm" {...head}>
              จุดสั่งซื้อ
            </SortHead>
            <SortHead
              sortKey="avgMonthlySales"
              className="num hide-sm"
              title="ยอดขายเฉลี่ยต่อเดือนจากไฟล์สต็อก"
              {...head}
            >
              ขายเฉลี่ย/เดือน
            </SortHead>
            <SortHead sortKey="status" {...head}>
              สถานะ
            </SortHead>
            {onMove && (
              <th className="hide-sm">
                <span className="sr-only">ทำรายการ</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id}>
              <td className="thumb-col">
                <ProductThumb url={imageUrls[p.imagePath]} name={p.name} size="row" />
              </td>
              <td className="mono hide-sm col-sku">{p.sku}</td>
              <td className="col-name">
                {/* มือถือไม่มีคอลัมน์รหัส แสดงรหัสบรรทัดแรกเหนือชื่อ */}
                {p.name !== p.sku && <div className="mono show-sm sku-first">{p.sku}</div>}
                <span className="product-name">{p.name}</span>
                {p.subcategory && <div className="sub show-sm">{p.subcategory}</div>}
                {p.barcode && <div className="sub mono">{p.barcode}</div>}
                <ShelfLocation product={p} placements={placementsByProduct?.get(p.id)} onOpenShelf={onOpenShelf} />
              </td>
              <td className="hide-sm dim col-category">{categoryLabel(p)}</td>
              {/* คอลัมน์คงเหลือไฮไลท์ให้นำสายตา ตัวเลขใช้สีตามสถานะ (ใกล้หมด / หมด) */}
              <td className={`num col-stock stock-${getStockStatus(p.onHand, p.reorderPoint)}`}>
                <b>{formatQuantity(p.onHand)}</b>
                <span className="show-sm dim"> {p.unit}</span>
              </td>
              <td className="num hide-sm">{p.repairQty > 0 ? formatQuantity(p.repairQty) : '–'}</td>
              <td className="num hide-sm">{formatQuantity(totalQty(p))}</td>
              <td className="hide-sm">{p.unit}</td>
              <td className="num hide-sm dim">{formatQuantity(p.reorderPoint)}</td>
              <td className="num hide-sm">{p.avgMonthlySales === null ? '–' : formatQuantity(p.avgMonthlySales)}</td>
              <td>
                <StockBadge status={getStockStatus(p.onHand, p.reorderPoint)} />
              </td>
              {onMove && (
                <td className="num hide-sm actions">
                  <button type="button" className="btn sm btn-in" onClick={() => onMove(p, MOVEMENT_TYPE.IN)}>
                    <span aria-hidden="true">＋</span> รับเข้า
                  </button>
                  <button
                    type="button"
                    className="btn sm btn-out"
                    onClick={() => onMove(p, MOVEMENT_TYPE.OUT)}
                    disabled={p.onHand <= 0}
                    title={p.onHand <= 0 ? 'ไม่มีของ เบิกออกไม่ได้' : undefined}
                  >
                    <span aria-hidden="true">－</span> เบิกออก
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
