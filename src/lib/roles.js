// ตรงกับ profiles.role ในฐานข้อมูล (supabase/migration_roles.sql)
export const ROLE = {
  ADMIN: 'admin', // Developer (เดิมเรียกเจ้าของร้าน): ทำได้ทุกอย่าง
  STORE_QC: 'store_qc', // Store/QC: ทำได้ทุกอย่างในแอป (เท่า admin)
  STAFF: 'staff', // พนักงาน (บัญชีเดิม): รับเข้า เบิกออก ส่งซ่อม ซ่อมเสร็จ
  // กรรมการผู้จัดการ (MD) ค่าในฐานข้อมูลยังเป็น 'manager': ดูข้อมูลอย่างเดียว + จัดการบัญชีผู้ใช้ (ยกเว้นบัญชี Developer)
  MANAGER: 'manager',
  MARKETING: 'marketing', // ดูอย่างเดียว
  ACCOUNTING: 'accounting', // แผนกบัญชี: ดูอย่างเดียว
  // แผนกที่เพิ่ม 2026-12-14 (supabase/migration_departments.sql) ดูอย่างเดียวทั้งหมด ของเข้า-ออกคลังผ่าน Store/QC
  HR: 'hr',
  SALES: 'sales',
  PURCHASING: 'purchasing',
  PRODUCTION: 'production',
  MAINTENANCE: 'maintenance',
}

// ชื่อบทบาทที่แสดงบนแถบบน
export const ROLE_LABEL = {
  [ROLE.ADMIN]: 'Developer',
  [ROLE.STORE_QC]: 'Store/QC',
  [ROLE.STAFF]: 'พนักงาน (staff)',
  [ROLE.MANAGER]: 'กรรมการผู้จัดการ (MD)',
  [ROLE.MARKETING]: 'ฝ่ายการตลาด (Marketing)',
  [ROLE.ACCOUNTING]: 'ฝ่ายบัญชี (Accounting)',
  [ROLE.HR]: 'ฝ่ายบุคคล (HR)',
  [ROLE.SALES]: 'ฝ่ายขาย (Sales)',
  [ROLE.PURCHASING]: 'ฝ่ายจัดซื้อ (Purchasing)',
  [ROLE.PRODUCTION]: 'ฝ่ายผลิต (Production)',
  [ROLE.MAINTENANCE]: 'ฝ่ายซ่อมบำรุง (Maintenance)',
}

// ทำได้ทุกอย่าง: เพิ่ม/แก้ไข/ปิดใช้งานสินค้า นำเข้าไฟล์ ปรับยอด ตัดจำหน่าย
const FULL_ACCESS = new Set([ROLE.ADMIN, ROLE.STORE_QC])
// บันทึกรายการเคลื่อนไหว (รับเข้า/เบิกออก/ส่งซ่อม/ซ่อมเสร็จ) ได้ บทบาทอื่นและค่าที่ไม่รู้จักดูอย่างเดียว
const CAN_RECORD = new Set([ROLE.ADMIN, ROLE.STORE_QC, ROLE.STAFF])

// ฐานข้อมูลตรวจซ้ำทุกข้อด้วย RLS / record_movement

// เพิ่ม/แก้ไข/ปิดใช้งานสินค้า
export function canManageProducts(role) {
  return FULL_ACCESS.has(role)
}

// ปรับยอด
export function canAdjust(role) {
  return FULL_ACCESS.has(role)
}

// ตัดจำหน่ายสินค้ารอซ่อมที่ซ่อมไม่ได้
export function canWriteOff(role) {
  return FULL_ACCESS.has(role)
}

// เบิกออกจาก PDF ของเว็บ seller (ผู้ใช้กำหนด 2026-11-19: เฉพาะ admin และ Store/QC)
export function canIssueFromPdf(role) {
  return FULL_ACCESS.has(role)
}

// ราคาทุนสินค้า (ข้อมูลลับ): Developer, MD, ฝ่ายบัญชี เท่านั้น ผู้ใช้กำหนด 2026-12-17 (Store/QC ไม่เห็น)
// ฐานข้อมูลตรวจซ้ำด้วย can_view_costs() ใน RLS ของ product_cost_lots
const CAN_VIEW_COSTS = new Set([ROLE.ADMIN, ROLE.MANAGER, ROLE.ACCOUNTING])
export function canViewCosts(role) {
  return CAN_VIEW_COSTS.has(role)
}

// รับเข้า / เบิกออก / ส่งซ่อม / ซ่อมเสร็จ
export function canRecordMovements(role) {
  return CAN_RECORD.has(role)
}

// ผังชั้นวาง: แก้โครงผัง (โซน ขนาด ทางเดิน ชื่อ/สีช่อง) ผู้ใช้กำหนด 2026-12-03
export function canEditShelf(role) {
  return FULL_ACCESS.has(role)
}

// ผังชั้นวาง: วาง/ย้าย/เอาสินค้าออกจากช่อง (คนที่บันทึกรับ-เบิกได้)
export function canPlaceProducts(role) {
  return CAN_RECORD.has(role)
}

// หน้าจัดการผู้ใช้ (สร้างบัญชี เปลี่ยนอีเมล/รหัสผ่าน ระงับ) ผู้ใช้กำหนด 2026-12-14: admin และ manager
// Edge Function manage-users ตรวจซ้ำฝั่งเซิร์ฟเวอร์ทุกครั้ง
export { canManageUsers } from '../../supabase/functions/manage-users/rules.js'
