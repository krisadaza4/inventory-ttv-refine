// ปรับยอดสินค้า (หน้าปรับยอด): ผู้ใช้เลือกเพิ่ม/ลด แล้วใส่จำนวนเป็นค่าบวก

// เหตุผลที่ใช้บ่อย (พิมพ์เองได้)
export const ADJUST_REASONS = ['นับสต็อกไม่ตรง', 'บันทึกผิด แก้ไขยอด', 'สินค้าเสียหาย', 'สินค้าสูญหาย', 'พบสินค้าเพิ่ม']

const POSITIVE_2 = /^\d+(\.\d{1,2})?$/

// direction 'add' | 'remove' คืนจำนวนแบบมีเครื่องหมายสำหรับ record_movement ถ้าไม่ถูกต้อง (ว่าง, 0, ติดลบ, ทศนิยมเกิน 2) คืน null
export function adjustQuantity(direction, quantity) {
  const text = String(quantity ?? '').trim()
  if (!POSITIVE_2.test(text)) return null
  const amount = Number(text)
  if (amount === 0) return null
  if (direction === 'add') return amount
  if (direction === 'remove') return -amount
  return null
}
