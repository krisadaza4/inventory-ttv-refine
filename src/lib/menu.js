import { canAdjust, canManageProducts, canManageUsers, canRecordMovements } from './roles.js'

export const PAGE = {
  PRODUCTS: 'products',
  SHELF: 'shelf',
  MOVE: 'move',
  ADJUST: 'adjust',
  HISTORY: 'history',
  SALES: 'sales',
  MANAGE: 'manage',
  USERS: 'users',
}

// เมนูซ้ายตาม design.md ข้อ 7 (short = ชื่อสั้นบนแถบล่างของมือถือ)
const MENU = [
  {
    label: 'งานประจำวัน',
    items: [
      { page: PAGE.PRODUCTS, label: 'สินค้าคงคลัง', short: 'สินค้า', icon: '▦' },
      { page: PAGE.SHELF, label: 'ผังชั้นวาง', short: 'ผัง', icon: '▥' },
      { page: PAGE.MOVE, label: 'รับเข้า / เบิกออก', short: 'รับ/เบิก', icon: '⇄', recordOnly: true },
      { page: PAGE.ADJUST, label: 'ปรับยอดสินค้า', short: 'ปรับยอด', icon: '±', adjustOnly: true },
      { page: PAGE.HISTORY, label: 'ประวัติการเคลื่อนไหว', short: 'ประวัติ', icon: '☰' },
      { page: PAGE.SALES, label: 'ยอดขายรายเดือน', short: 'ยอดขาย', icon: '▤' },
    ],
  },
  {
    label: 'ผู้ดูแล',
    items: [
      { page: PAGE.MANAGE, label: 'จัดการสินค้า', short: 'จัดการ', icon: '✎', manageOnly: true },
      { page: PAGE.USERS, label: 'จัดการผู้ใช้', short: 'ผู้ใช้', icon: '◎', usersOnly: true },
    ],
  },
]

// recordOnly = หน้าที่ใช้บันทึกรายการ (ดูอย่างเดียวไม่เห็น) adjustOnly = หน้าปรับยอด (admin / Store/QC)
// manageOnly = จัดการสินค้า (admin / Store/QC) usersOnly = จัดการผู้ใช้ (admin / กรรมการผู้จัดการ) กลุ่มที่ไม่เหลือหน้าไม่แสดง
const allowedFor = (role) => (item) =>
  (!item.recordOnly || canRecordMovements(role)) &&
  (!item.adjustOnly || canAdjust(role)) &&
  (!item.manageOnly || canManageProducts(role)) &&
  (!item.usersOnly || canManageUsers(role))

export function getMenu(role) {
  return MENU.map((group) => ({ ...group, items: group.items.filter(allowedFor(role)) }))
    .filter((group) => group.items.length > 0)
}

export function getPageInfo(page) {
  for (const group of MENU) {
    const item = group.items.find((i) => i.page === page)
    if (item) return { ...item, group: group.label }
  }
  return null
}
