import { useState } from 'react'
import { PAGE } from '../lib/menu.js'
import { canIssueFromPdf, canRecordMovements } from '../lib/roles.js'
import { formatQuantity } from '../lib/numberFormat.js'
import {
  MOVEMENT_LABEL,
  MOVEMENT_TYPE,
  NOTE_REQUIRED_TYPES,
  REPAIR_REASONS,
  REPAIR_TYPES,
  allowedMovementTypes,
  getStockStatus,
  searchProductPicks,
  stockAfter,
  validateMovement,
} from '../lib/stockRules.js'
import BulkIssueDialog from './BulkIssueDialog.jsx'
import BulkReceivePanel from './BulkReceivePanel.jsx'
import ExpressIssueDialog from './ExpressIssueDialog.jsx'
import PageHead from './PageHead.jsx'
import PdfIssueDialog from './PdfIssueDialog.jsx'
import ProductThumb from './ProductThumb.jsx'
import StockBadge from './StockBadge.jsx'
import ThaiDateInput from './ThaiDateInput.jsx'
import PickMore from './PickMore.jsx'

const TYPE_LABEL = MOVEMENT_LABEL
const MAX_PICKS = 8

const NOTE_PLACEHOLDER = {
  [MOVEMENT_TYPE.ADJUST]: 'การปรับยอดต้องระบุเหตุผล',
  [MOVEMENT_TYPE.TO_REPAIR]: 'เหตุผลที่ส่งซ่อม เช่น สปาร์คเสีย',
  [MOVEMENT_TYPE.REPAIRED]: 'ซ่อมอะไรไป เช่น เปลี่ยนสปาร์คแล้ว',
  [MOVEMENT_TYPE.WRITE_OFF]: 'เหตุผลที่ตัดจำหน่าย เช่น ซ่อมไม่ได้',
}

// ข้อความผิดพลาดสีแดงใต้ช่อง
function FieldError({ id, message }) {
  if (!message) return null
  return (
    <div className="err" id={id}>
      {message}
    </div>
  )
}

// หน้ารับเข้า / เบิกออก (design.md ข้อ 7) intent = สินค้าและประเภทที่เลือกมาจากตารางสินค้า
export default function MovementPage({
  products,
  imageUrls,
  loadState,
  role,
  today,
  intent,
  repository,
  onSaved,
}) {
  const [productQuery, setProductQuery] = useState('')
  const [productId, setProductId] = useState(intent?.productId ?? '')
  const [type, setType] = useState(intent?.type ?? MOVEMENT_TYPE.IN)
  const [quantity, setQuantity] = useState('')
  const [movementDate, setMovementDate] = useState(today)
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [serverError, setServerError] = useState(null)
  const [notice, setNotice] = useState(null)
  // หน้าต่างเบิกออกหลายรายการ
  const [bulkOpen, setBulkOpen] = useState(false)
  // หน้าต่างเบิกออกจาก PDF (admin / Store/QC)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [csvOpen, setCsvOpen] = useState(false)
  // แผงรับเข้าหลายรายการ (เหมือนในหน้าสินค้าคงคลัง)
  const [receiveOpen, setReceiveOpen] = useState(false)

  // ปรับยอดย้ายไปหน้า "ปรับยอดสินค้า" แล้ว
  const types = allowedMovementTypes(role).filter((t) => t !== MOVEMENT_TYPE.ADJUST)
  const product = products.find((p) => p.id === productId) ?? null
  // สินค้าที่เลือกอยู่แสดงเสมอ แม้ไม่ตรงคำค้น
  // ค้นหาแล้วกดเลือกจากรายการที่ขึ้นใต้ช่อง (แบบเดียวกับเบิกออกหลายรายการ) แสดงไม่เกิน MAX_PICKS รายการ
  const [expandedQuery, setExpandedQuery] = useState(null)
  const matches = searchProductPicks(products, productQuery)
  const picks = expandedQuery === productQuery ? matches : matches.slice(0, MAX_PICKS)
  const pickProduct = (picked) => {
    setProductId(picked.id)
    setProductQuery('')
    setErrors((current) => {
      if (!current.productId) return current
      const { productId: _removed, ...rest } = current
      return rest
    })
  }
  const after = product ? stockAfter(product, type, quantity) : null
  const noteRequired = NOTE_REQUIRED_TYPES.includes(type)
  const isRepairType = REPAIR_TYPES.includes(type)
  // แสดงยอดรอซ่อมเมื่อเกี่ยวข้อง
  const showRepair = Boolean(product) && (isRepairType || product.repairQty > 0)
  const productError = errors.productId

  const clearForm = () => {
    setQuantity('')
    setNote('')
    setMovementDate(today)
    setErrors({})
    setServerError(null)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setNotice(null)
    setServerError(null)
    const movement = { productId, type, quantity, movementDate, note }
    const found = product ? validateMovement(movement, product, role, today) : {}
    if (!product) found.productId = 'กรุณาเลือกสินค้า'
    setErrors(found)
    if (Object.keys(found).length > 0) return

    setSubmitting(true)
    const { error } = await repository.recordMovement(movement)
    setSubmitting(false)
    if (error) {
      setServerError(error)
      return
    }
    setNotice(
      `บันทึก${TYPE_LABEL[type]} ${product.name} ${formatQuantity(quantity, { signed: type === MOVEMENT_TYPE.ADJUST })} ${product.unit} แล้ว`,
    )
    clearForm()
    onSaved()
  }

  return (
    <>
      <PageHead
        page={PAGE.MOVE}
        title="บันทึกรับเข้า / เบิกออก / ส่งซ่อม"
        actions={
          <div className="head-actions">
            {canIssueFromPdf(role) && (
              <button type="button" className="btn btn-out" onClick={() => setPdfOpen(true)} disabled={loadState !== 'ready'}>
                <span aria-hidden="true">－</span> เบิกออกจาก PDF
              </button>
            )}
            {canRecordMovements(role) && (
              <button type="button" className="btn btn-out" onClick={() => setCsvOpen(true)} disabled={loadState !== 'ready'}>
                <span aria-hidden="true">－</span> เบิกออกจาก CSV (Express)
              </button>
            )}
            <button
              type="button"
              className="btn btn-in"
              onClick={() => {
                setReceiveOpen(true)
                setNotice(null)
              }}
              disabled={receiveOpen || loadState !== 'ready'}
            >
              <span aria-hidden="true">＋</span> รับเข้าหลายรายการ
            </button>
            <button type="button" className="btn btn-out" onClick={() => setBulkOpen(true)} disabled={loadState !== 'ready'}>
              <span aria-hidden="true">－</span> เบิกออกหลายรายการ
            </button>
          </div>
        }
      />

      {bulkOpen && (
        <BulkIssueDialog
          products={products}
          role={role}
          today={today}
          repository={repository}
          onClose={() => setBulkOpen(false)}
          onSaved={(message) => {
            setBulkOpen(false)
            setNotice(message)
            onSaved()
          }}
        />
      )}

      {receiveOpen && (
        <BulkReceivePanel
          products={products}
          imageUrls={imageUrls}
          role={role}
          today={today}
          repository={repository}
          onSaved={(message) => {
            // message = null คือบันทึกได้บางส่วน (ข้อความผิดพลาดแสดงในแผง) แผงยังเปิดอยู่
            if (message) {
              setNotice(message)
              setReceiveOpen(false)
            }
            onSaved()
          }}
          onClose={() => setReceiveOpen(false)}
        />
      )}

      {pdfOpen && (
        <PdfIssueDialog
          products={products}
          role={role}
          today={today}
          repository={repository}
          onClose={() => setPdfOpen(false)}
          onSaved={(message) => {
            setPdfOpen(false)
            setNotice(message)
            onSaved()
          }}
        />
      )}

      {csvOpen && (
        <ExpressIssueDialog
          products={products}
          role={role}
          today={today}
          repository={repository}
          onClose={() => setCsvOpen(false)}
          onSaved={(message) => {
            setCsvOpen(false)
            setNotice(message)
            onSaved()
          }}
        />
      )}

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <form className="panel" onSubmit={handleSubmit} noValidate>
        <div className="panel-head">รายละเอียดรายการ</div>
        {serverError && (
          <p className="alert form-alert" role="alert">
            บันทึกไม่สำเร็จ: {serverError}
          </p>
        )}

        <div className="panel-body form-grid">
          <label className="req" htmlFor="move-product">
            สินค้า
          </label>
          <div className="stack issue-search">
            <input
              id="move-product"
              type="search"
              autoComplete="off"
              placeholder={
                loadState === 'loading' ? 'กำลังโหลดรายการสินค้า…' : 'พิมพ์ชื่อ / รหัส / บาร์โค้ด แล้วกดเลือกสินค้า (Enter = เลือกรายการแรก)'
              }
              aria-label="ค้นหาสินค้า"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (picks[0]) pickProduct(picks[0])
                } else if (e.key === 'Escape' && productQuery !== '') {
                  e.preventDefault()
                  setProductQuery('')
                }
              }}
              disabled={loadState !== 'ready'}
              aria-invalid={Boolean(productError)}
              aria-describedby={productError ? 'move-product-err' : undefined}
            />
            {productQuery.trim() !== '' && (
              <ul className="pick-list" aria-label="ผลการค้นหา">
                {picks.length === 0 && <li className="dim pick-empty">ไม่พบสินค้า</li>}
                {picks.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="pick-item" onClick={() => pickProduct(p)}>
                      <span className="mono">{p.sku}</span>
                      <span className="pick-name">{p.name !== p.sku ? p.name : ''}</span>
                      <span className="dim">
                        {p.onHand > 0 ? `คงเหลือ ${formatQuantity(p.onHand)} ${p.unit}` : 'หมด'}
                        {p.repairQty > 0 ? ` · รอซ่อม ${formatQuantity(p.repairQty)}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
                <PickMore hidden={matches.length - picks.length} onShowAll={() => setExpandedQuery(productQuery)} />
              </ul>
            )}
            {product && productQuery.trim() === '' && (
              <div className="picked-product">
                <span className="mono">{product.sku}</span>
                {product.name !== product.sku && <span>{product.name}</span>}
                <span className="dim">
                  คงเหลือ {formatQuantity(product.onHand)} {product.unit}
                  {product.repairQty > 0 ? ` · รอซ่อม ${formatQuantity(product.repairQty)}` : ''}
                </span>
                <button type="button" className="btn sm" onClick={() => setProductId('')} aria-label="ล้างสินค้าที่เลือก">
                  ✕
                </button>
              </div>
            )}
            <FieldError id="move-product-err" message={productError} />
          </div>

          <span className="label req" id="move-type-label">
            ประเภท
          </span>
          <div>
            <div className="radio" role="radiogroup" aria-labelledby="move-type-label">
              {types.map((t) => (
                <label key={t}>
                  <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} />{' '}
                  {TYPE_LABEL[t]}
                </label>
              ))}
            </div>
            <FieldError message={errors.type} />
          </div>

          <label className="req" htmlFor="move-qty">
            จำนวน
          </label>
          <div>
            <input
              id="move-qty"
              className="short"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              aria-invalid={Boolean(errors.quantity)}
              aria-describedby="move-qty-hint"
            />{' '}
            <span className="dim">{product?.unit}</span>
            <div className="hint" id="move-qty-hint">
              {type === MOVEMENT_TYPE.ADJUST
                ? 'ใส่ค่าบวกเพื่อเพิ่ม หรือค่าลบเพื่อลด ทศนิยมไม่เกิน 2 ตำแหน่ง'
                : type === MOVEMENT_TYPE.TO_REPAIR
                  ? 'ย้ายจากของดีไปรอซ่อม (เบิกไม่ได้จนกว่าจะซ่อมเสร็จ)'
                  : type === MOVEMENT_TYPE.REPAIRED
                    ? 'ย้ายจากรอซ่อมกลับเป็นของดี'
                    : type === MOVEMENT_TYPE.WRITE_OFF
                      ? 'ตัดออกจากยอดรอซ่อม (ซ่อมไม่ได้)'
                      : 'ทศนิยมไม่เกิน 2 ตำแหน่ง'}
            </div>
            <FieldError message={errors.quantity} />
          </div>

          <label className="req" htmlFor="move-date">
            วันที่
          </label>
          <div>
            <ThaiDateInput
              id="move-date"
              max={today}
              value={movementDate}
              onChange={setMovementDate}
              invalid={Boolean(errors.movementDate)}
            />{' '}
            <span className="hint">ห้ามเลือกวันในอนาคต</span>
            <FieldError message={errors.movementDate} />
          </div>

          <label className={noteRequired ? 'req' : undefined} htmlFor="move-note">
            {isRepairType ? 'เหตุผล' : 'หมายเหตุ'}
          </label>
          <div>
            <textarea
              id="move-note"
              rows={2}
              placeholder={NOTE_PLACEHOLDER[type] ?? 'เช่น ขายหน้าร้าน'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-invalid={Boolean(errors.note)}
            />
            {isRepairType && (
              <div className="chips" aria-label="เหตุผลที่ใช้บ่อย">
                {REPAIR_REASONS.map((reason) => (
                  <button key={reason} type="button" className="btn sm" onClick={() => setNote(reason)}>
                    {reason}
                  </button>
                ))}
              </div>
            )}
            <FieldError message={errors.note} />
          </div>

          <span className="label">ผลลัพธ์</span>
          <div className="preview" aria-live="polite">
            {product ? (
              <>
                <ProductThumb url={imageUrls[product.imagePath]} name={product.name} size="md" />
                <span>
                  คงเหลือตอนนี้ <b>{formatQuantity(product.onHand)}</b>
                </span>
                <span aria-hidden="true">→</span>
                <span>
                  หลังบันทึก <b>{after === null ? '–' : formatQuantity(after.onHand)}</b> {product.unit}
                </span>
                {showRepair && (
                  <span>
                    รอซ่อม <b>{formatQuantity(product.repairQty)}</b> →{' '}
                    <b>{after === null ? '–' : formatQuantity(after.repairQty)}</b>
                  </span>
                )}
                {product.location && <span className="dim">ที่เก็บ: {product.location}</span>}
                {after !== null &&
                  (after.onHand < 0 || after.repairQty < 0 ? (
                    <span className="badge out">ติดลบ บันทึกไม่ได้</span>
                  ) : (
                    <StockBadge status={getStockStatus(after.onHand, product.reorderPoint)} />
                  ))}
              </>
            ) : (
              <span className="dim">เลือกสินค้าเพื่อดูคงเหลือ</span>
            )}
          </div>
        </div>

        <div className="form-actions">
          <button type="button" className="btn" onClick={clearForm} disabled={submitting}>
            ล้างข้อมูล
          </button>
          <button type="submit" className="btn primary" disabled={submitting || loadState !== 'ready'}>
            {submitting ? 'กำลังบันทึก…' : 'บันทึกรายการ'}
          </button>
        </div>
      </form>
    </>
  )
}
