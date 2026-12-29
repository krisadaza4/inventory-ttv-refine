import { useState } from 'react'
import { COST_PLAN } from '../lib/costPlan.js'
import ProductDialog from './ProductDialog.jsx'

const STATUS_BADGE = {
  done: ['ok', 'ใช้ได้แล้ว'],
  next: ['low', 'แผน'],
  ask: ['out', 'รอตรวจ'],
}

// หน้าต่าง "แผนระบบต้นทุนสินค้า" หน้าตาแบบเดียวกับ "มีอะไรใหม่"
// onClose(hide) ทุกทางปิด (รับทราบ / ✕ / Esc / คลิกนอกกล่อง) ส่งค่าช่องติ๊ก "ไม่แสดงอีก" ไปด้วย
export default function CostPlanDialog({ open, seen, onClose }) {
  const [hide, setHide] = useState(seen)
  const close = () => onClose(hide)
  return (
    <ProductDialog open={open} label="แผนระบบต้นทุนสินค้า" onRequestClose={close} className="product-dialog changelog-dialog">
      <div className="panel">
        <div className="panel-head">แผนระบบต้นทุนสินค้า</div>
        <div className="panel-body cl-body">
          <p className="cost-plan-lead dim">สรุปคร่าว ๆ สำหรับฝ่ายบัญชี: ระบบคิดต้นทุนอย่างไร และมีอะไรที่ต้องตรวจต่อ</p>
          {COST_PLAN.map((section) => {
            const [tone, label] = STATUS_BADGE[section.status]
            return (
              <section key={section.title} className="cl-release">
                <h3>
                  {section.title}
                  <span className={`badge ${tone}`}>{label}</span>
                </h3>
                <ul>
                  {section.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
        <div className="form-actions">
          <label className="check push-left">
            <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> ไม่แสดงอีก
            <span className="dim"> (จนกว่าแผนจะเปลี่ยน)</span>
          </label>
          <button type="button" className="btn primary" onClick={close}>
            รับทราบ
          </button>
        </div>
      </div>
    </ProductDialog>
  )
}
