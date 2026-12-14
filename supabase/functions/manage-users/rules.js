// กติกาการจัดการผู้ใช้ (ใช้ทั้งใน Edge Function และหน้าเว็บ ทดสอบด้วย vitest)
// หน้าเว็บใช้แค่ซ่อนปุ่ม/ตรวจฟอร์ม ตัวตัดสินจริงคือ Edge Function ที่เรียก checkUpdate / checkCreate

// ต้องตรงกับ profiles_role_valid (supabase/migration_departments.sql) และ ROLE ใน src/lib/roles.js
// 'manager' = กรรมการผู้จัดการ (MD) แผนกตั้งแต่ marketing ลงไปดูอย่างเดียว
export const ROLES = [
  'admin',
  'store_qc',
  'staff',
  'manager',
  'marketing',
  'accounting',
  'hr',
  'sales',
  'purchasing',
  'production',
  'maintenance',
]
// บทบาทที่เปิดหน้าจัดการผู้ใช้ได้
export const USER_ADMIN_ROLES = ['admin', 'manager']

export const PASSWORD_MIN = 8
export const NAME_MAX = 60
// ระงับบัญชี = แบนยาว 100 ปี
export const BAN_DURATION = '876000h'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const RULE_ERROR = {
  FORBIDDEN: 'ไม่มีสิทธิ์จัดการผู้ใช้',
  ADMIN_TARGET: 'กรรมการผู้จัดการ (MD) แก้บัญชี Developer ไม่ได้',
  ADMIN_GRANT: 'กรรมการผู้จัดการ (MD) ตั้งบทบาท Developer ไม่ได้',
  SELF_ROLE: 'เปลี่ยนบทบาทของตัวเองไม่ได้',
  SELF_BAN: 'ระงับบัญชีตัวเองไม่ได้',
  INVALID_ROLE: 'บทบาทไม่ถูกต้อง',
  INVALID_EMAIL: 'รูปแบบอีเมลไม่ถูกต้อง',
  INVALID_NAME: `ชื่อต้องไม่ว่างและยาวไม่เกิน ${NAME_MAX} ตัวอักษร`,
  INVALID_PASSWORD: `รหัสผ่านต้องยาวอย่างน้อย ${PASSWORD_MIN} ตัวอักษร`,
  NOTHING_TO_CHANGE: 'ไม่มีข้อมูลที่เปลี่ยน',
}

export function canManageUsers(role) {
  return USER_ADMIN_ROLES.includes(role)
}

export const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase()

export function validEmail(email) {
  return EMAIL_RE.test(normalizeEmail(email))
}

export function validName(name) {
  const trimmed = String(name ?? '').trim()
  return trimmed.length > 0 && trimmed.length <= NAME_MAX
}

export function validPassword(password) {
  return typeof password === 'string' && password.length >= PASSWORD_MIN
}

// manager แก้บัญชีนี้ได้ไหม (ใช้ซ่อนปุ่มในหน้าเว็บด้วย)
export function canEditTarget(actorRole, targetRole) {
  if (!canManageUsers(actorRole)) return false
  return actorRole === 'admin' || targetRole !== 'admin'
}

// บทบาทที่ผู้ใช้คนนี้เลือกให้คนอื่นได้
export function assignableRoles(actorRole) {
  if (actorRole === 'admin') return ROLES
  if (actorRole === 'manager') return ROLES.filter((r) => r !== 'admin')
  return []
}

// สร้างบัญชีใหม่ คืนข้อความผิดพลาด หรือ null
export function checkCreate(actorRole, { email, password, displayName, role }) {
  if (!canManageUsers(actorRole)) return RULE_ERROR.FORBIDDEN
  if (!ROLES.includes(role)) return RULE_ERROR.INVALID_ROLE
  if (!assignableRoles(actorRole).includes(role)) return RULE_ERROR.ADMIN_GRANT
  if (!validEmail(email)) return RULE_ERROR.INVALID_EMAIL
  if (!validName(displayName)) return RULE_ERROR.INVALID_NAME
  if (!validPassword(password)) return RULE_ERROR.INVALID_PASSWORD
  return null
}

// แก้บัญชีที่มีอยู่ changes = { displayName?, role?, email?, password?, banned? } (มีเฉพาะช่องที่เปลี่ยน)
// actor = { id, role } target = { id, role }
export function checkUpdate(actor, target, changes) {
  if (!canManageUsers(actor.role)) return RULE_ERROR.FORBIDDEN
  if (!canEditTarget(actor.role, target.role)) return RULE_ERROR.ADMIN_TARGET
  const keys = Object.keys(changes).filter((k) => changes[k] !== undefined)
  if (keys.length === 0) return RULE_ERROR.NOTHING_TO_CHANGE
  const self = actor.id === target.id
  if ('role' in changes && changes.role !== undefined) {
    if (!ROLES.includes(changes.role)) return RULE_ERROR.INVALID_ROLE
    if (self) return RULE_ERROR.SELF_ROLE
    if (!assignableRoles(actor.role).includes(changes.role)) return RULE_ERROR.ADMIN_GRANT
  }
  if (changes.banned !== undefined) {
    if (typeof changes.banned !== 'boolean') return RULE_ERROR.FORBIDDEN
    if (self && changes.banned) return RULE_ERROR.SELF_BAN
  }
  if (changes.displayName !== undefined && !validName(changes.displayName)) return RULE_ERROR.INVALID_NAME
  if (changes.email !== undefined && !validEmail(changes.email)) return RULE_ERROR.INVALID_EMAIL
  if (changes.password !== undefined && !validPassword(changes.password)) return RULE_ERROR.INVALID_PASSWORD
  return null
}

// บัญชีถูกระงับอยู่ไหม (banned_until อยู่ในอนาคต)
export function isBanned(bannedUntil, now = Date.now()) {
  if (!bannedUntil) return false
  const t = Date.parse(bannedUntil)
  return Number.isFinite(t) && t > now
}
