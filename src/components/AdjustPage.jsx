import { useState } from 'react'
import { PAGE } from '../lib/menu.js'
import { formatQuantity } from '../lib/numberFormat.js'
import { ADJUST_REASONS, adjustQuantity } from '../lib/adjust.js'
import { MOVEMENT_TYPE, getStockStatus, searchProductPicks, stockAfter, validateMovement } from '../lib/stockRules.js'
import PageHead from './PageHead.jsx'
import ProductThumb from './ProductThumb.jsx'
import StockBadge from './StockBadge.jsx'
import ThaiDateInput from './ThaiDateInput.jsx'
import PickMore from './PickMore.jsx'

const MAX_PICKS = 8

function FieldError({ id, message }) {
  if (!message) return null
  return (
    <div className="err" id={id}>
      {message}
    </div>
  )
}

// หน้าปรับยอดสินค้า (admin / Store/QC) เลือกเพิ่มหรือลด แล้วใส่จำนวนเป็นค่าบวก บันทึกเป็นรายการ "ปรับยอด"
export default function AdjustPage({ products, imageUrls, loadState, role, today, repository, onSaved }) {
  const [productQuery, setProductQuery] = useState('')
  const [productId, setProductId] = useState('')
  const [direction, setDirection] = useState('add')
  const [quantity, setQuantity] = useState('')
  const [movementDate, setMovementDate] = useState(today)
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [serverError, setServerError] = useState(null)
  const [notice, setNotice] = useState(null)

  const product = products.find((p) => p.id === productId) ?? null
  // กด "แสดงอีก n รายการ" แล้วแสดงครบเฉพาะคำค้นนั้น พิมพ์ต่อแล้วกลับมาแสดง MAX_PICKS
  const [expandedQuery, setExpandedQuery] = useState(null)
  const matches = searchProductPicks(products, productQuery)
  const picks = expandedQuery === productQuery ? matches : matches.slice(0, MAX_PICKS)
  const signed = adjustQuantity(direction, quantity)
  const after = product && signed !== null ? stockAfter(product, MOVEMENT_TYPE.ADJUST, signed) : null

  const pickProduct = (picked) => {
    setProductId(picked.id)
    setProductQuery('')
    setErrors(({ productId: _removed, ...rest }) => rest)
  }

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
    const movement = { productId, type: MOVEMENT_TYPE.ADJUST, quantity: signed ?? '', movementDate, note }
    const found = product ? validateMovement(movement, product, role, today) : { productId: 'กรุณาเลือกสินค้า' }
    if (signed === null) found.quantity = 'จำนวนต้องเป็นตัวเลขมากกว่า 0 ทศนิยมไม่เกิน 2 ตำแหน่ง'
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
      `ปรับยอด ${product.sku} ${formatQuantity(signed, { signed: true })} ${product.unit} แล้ว (คงเหลือ ${formatQuantity(after.onHand)})`,
    )
    clearForm()
    onSaved()
  }

  return (
    <>
      <PageHead page={PAGE.ADJUST} title="ปรับยอดสินค้า" />

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <form className="panel" onSubmit={handleSubmit} noValidate>
        <div className="panel-head">ปรับยอดคงเหลือ (เพิ่ม / ลด)</div>
        {serverError && (
          <p className="alert form-alert" role="alert">
            บันทึกไม่สำเร็จ: {serverError}
          </p>
        )}

        <div className="panel-body form-grid">
          <label className="req" htmlFor="adj-product">
            สินค้า
          </label>
          <div className="stack issue-search">
            <input
              id="adj-product"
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
              aria-invalid={Boolean(errors.productId)}
              aria-describedby={errors.productId ? 'adj-product-err' : undefined}
            />
            {productQuery.trim() !== '' && (
              <ul className="pick-list" aria-label="ผลการค้นหา">
                {picks.length === 0 && <li className="dim pick-empty">ไม่พบสินค้า</li>}
                {picks.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="pick-item" onClick={() => pickProduct(p)}>
                      <span className="mono">{p.sku}</span>
                      <span className="pick-name">{p.name !== p.sku ? p.name : ''}</span>
                      <span className="dim">{p.onHand > 0 ? `คงเหลือ ${formatQuantity(p.onHand)} ${p.unit}` : 'หมด'}</span>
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
                </span>
                <button type="button" className="btn sm" onClick={() => setProductId('')} aria-label="ล้างสินค้าที่เลือก">
                  ✕
                </button>
              </div>
            )}
            <FieldError id="adj-product-err" message={errors.productId} />
          </div>

          <span className="label req" id="adj-dir-label">
            ปรับแบบ
          </span>
          <div>
            <div className="adjust-toggle" role="radiogroup" aria-labelledby="adj-dir-label">
              <label className={direction === 'add' ? 'adj-add on' : 'adj-add'}>
                <input type="radio" name="direction" value="add" checked={direction === 'add'} onChange={() => setDirection('add')} />
                <span aria-hidden="true">＋</span> เพิ่มยอด
              </label>
              <label className={direction === 'remove' ? 'adj-remove on' : 'adj-remove'}>
                <input
                  type="radio"
                  name="direction"
                  value="remove"
                  checked={direction === 'remove'}
                  onChange={() => setDirection('remove')}
                />
                <span aria-hidden="true">－</span> ลดยอด
              </label>
            </div>
            <FieldError message={errors.type} />
          </div>

          <label className="req" htmlFor="adj-qty">
            จำนวน
          </label>
          <div>
            <input
              id="adj-qty"
              className="short"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              aria-invalid={Boolean(errors.quantity)}
              aria-describedby="adj-qty-hint"
            />{' '}
            <span className="dim">{product?.unit}</span>
            <div className="hint" id="adj-qty-hint">
              ใส่จำนวนที่ต้องการ{direction === 'add' ? 'เพิ่ม' : 'ลด'} ทศนิยมไม่เกิน 2 ตำแหน่ง
            </div>
            <FieldError message={errors.quantity} />
          </div>

          <label className="req" htmlFor="adj-date">
            วันที่
          </label>
          <div>
            <ThaiDateInput id="adj-date" max={today} value={movementDate} onChange={setMovementDate} invalid={Boolean(errors.movementDate)} />{' '}
            <span className="hint">ห้ามเลือกวันในอนาคต</span>
            <FieldError message={errors.movementDate} />
          </div>

          <label className="req" htmlFor="adj-note">
            เหตุผล
          </label>
          <div>
            <textarea
              id="adj-note"
              rows={2}
              placeholder="การปรับยอดต้องระบุเหตุผล เช่น นับสต็อกไม่ตรง"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-invalid={Boolean(errors.note)}
            />
            <div className="chips" aria-label="เหตุผลที่ใช้บ่อย">
              {ADJUST_REASONS.map((reason) => (
                <button key={reason} type="button" className="btn sm" onClick={() => setNote(reason)}>
                  {reason}
                </button>
              ))}
            </div>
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
                  หลังปรับ <b>{after === null ? '–' : formatQuantity(after.onHand)}</b> {product.unit}
                </span>
                {signed !== null && (
                  <span className={direction === 'add' ? 'adj-delta add' : 'adj-delta remove'}>
                    {formatQuantity(signed, { signed: true })}
                  </span>
                )}
                {after !== null &&
                  (after.onHand < 0 ? (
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
            {submitting ? 'กำลังบันทึก…' : 'บันทึกปรับยอด'}
          </button>
        </div>
      </form>
    </>
  )
}
