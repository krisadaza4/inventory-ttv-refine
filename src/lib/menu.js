import { canAdjust, canManageProducts, canManageUsers, canRecordMovements, canViewCosts } from './roles.js'

export const PAGE = {
  PRODUCTS: 'products',
  SHELF: 'shelf',
  MOVE: 'move',
  ADJUST: 'adjust',
  HISTORY: 'history',
  SALES: 'sales',
  COST: 'cost',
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
      { page: PAGE.COST, label: 'ต้นทุนสินค้า', short: 'ต้นทุน', icon: '฿', costOnly: true },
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
// costOnly = ต้นทุนสินค้า (admin / กรรมการผู้จัดการ / ฝ่ายบัญชี)
const allowedFor = (role) => (item) =>
  (!item.recordOnly || canRecordMovements(role)) &&
  (!item.adjustOnly || canAdjust(role)) &&
  (!item.manageOnly || canManageProducts(role)) &&
  (!item.usersOnly || canManageUsers(role)) &&
  (!item.costOnly || canViewCosts(role))

export function getMenu(role) {
  return MENU.map((group) => ({ ...group, items: group.items.filter(allowedFor(role)) }))
    .filter((group) => group.items.length > 0)
}

// แถบล่างของมือถือ: ไม่เกิน 5 ปุ่ม ถ้าเมนูมากกว่านั้น แสดง 4 ปุ่มหลัก + ปุ่ม ⋯ เพิ่มเติม (รวมเมนูที่เหลือ)
export const MOBILE_MAX = 5
const MOBILE_PRIMARY = [PAGE.PRODUCTS, PAGE.MOVE, PAGE.HISTORY, PAGE.SALES]

// คืน { primary: [item], more: [item] } เรียงตามลำดับเมนู
export function getMobileMenu(role) {
  const items = getMenu(role).flatMap((group) => group.items)
  if (items.length <= MOBILE_MAX) return { primary: items, more: [] }
  const slots = MOBILE_MAX - 1
  const wanted = MOBILE_PRIMARY.filter((page) => items.some((item) => item.page === page))
  for (const item of items) {
    if (wanted.length >= slots) break
    if (!wanted.includes(item.page)) wanted.push(item.page)
  }
  const keep = new Set(wanted.slice(0, slots))
  return { primary: items.filter((item) => keep.has(item.page)), more: items.filter((item) => !keep.has(item.page)) }
}

export function getPageInfo(page) {
  for (const group of MENU) {
    const item = group.items.find((i) => i.page === page)
    if (item) return { ...item, group: group.label }
  }
  return null
}
