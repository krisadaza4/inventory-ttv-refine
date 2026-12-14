import { describe, expect, it } from 'vitest'
import {
  RULE_ERROR,
  assignableRoles,
  canEditTarget,
  canManageUsers,
  checkCreate,
  checkUpdate,
  isBanned,
  normalizeEmail,
} from './rules.js'

const admin = { id: 'a', role: 'admin' }
const manager = { id: 'm', role: 'manager' }
const staff = { id: 's', role: 'staff' }
const okCreate = { email: 'new@ttv.com', password: '12345678', displayName: 'ใหม่', role: 'staff' }

describe('สิทธิ์เปิดหน้าจัดการผู้ใช้', () => {
  it('เฉพาะ admin และ manager', () => {
    expect(['admin', 'manager'].every(canManageUsers)).toBe(true)
    expect(['store_qc', 'staff', 'marketing', 'accounting', undefined].some(canManageUsers)).toBe(false)
  })

  it('manager แก้บัญชี admin ไม่ได้ admin แก้ได้ทุกบัญชี', () => {
    expect(canEditTarget('manager', 'admin')).toBe(false)
    expect(canEditTarget('manager', 'manager')).toBe(true)
    expect(canEditTarget('admin', 'admin')).toBe(true)
    expect(canEditTarget('staff', 'staff')).toBe(false)
  })

  it('manager (MD) ตั้งบทบาท admin ไม่ได้ แต่เลือกทุกแผนกได้', () => {
    expect(assignableRoles('manager')).not.toContain('admin')
    for (const dept of ['hr', 'sales', 'purchasing', 'production', 'maintenance', 'marketing', 'accounting']) {
      expect(assignableRoles('manager')).toContain(dept)
      expect(checkCreate('manager', { ...okCreate, role: dept })).toBeNull()
    }
    expect(assignableRoles('admin')).toContain('admin')
    expect(assignableRoles('staff')).toEqual([])
  })
})

describe('checkCreate', () => {
  it('ข้อมูลครบ ผ่าน', () => {
    expect(checkCreate('manager', okCreate)).toBeNull()
  })

  it('บทบาทอื่นสร้างไม่ได้', () => {
    expect(checkCreate('staff', okCreate)).toBe(RULE_ERROR.FORBIDDEN)
    expect(checkCreate('store_qc', okCreate)).toBe(RULE_ERROR.FORBIDDEN)
  })

  it('manager สร้าง admin ไม่ได้ แต่ admin สร้างได้', () => {
    expect(checkCreate('manager', { ...okCreate, role: 'admin' })).toBe(RULE_ERROR.ADMIN_GRANT)
    expect(checkCreate('admin', { ...okCreate, role: 'admin' })).toBeNull()
  })

  it('ตรวจอีเมล ชื่อ รหัสผ่าน บทบาท', () => {
    expect(checkCreate('admin', { ...okCreate, email: 'abc' })).toBe(RULE_ERROR.INVALID_EMAIL)
    expect(checkCreate('admin', { ...okCreate, displayName: '  ' })).toBe(RULE_ERROR.INVALID_NAME)
    expect(checkCreate('admin', { ...okCreate, password: '1234567' })).toBe(RULE_ERROR.INVALID_PASSWORD)
    expect(checkCreate('admin', { ...okCreate, role: 'owner' })).toBe(RULE_ERROR.INVALID_ROLE)
  })
})

describe('checkUpdate', () => {
  it('manager แก้พนักงานได้', () => {
    expect(checkUpdate(manager, staff, { email: 'x@ttv.com', password: 'abcdefgh' })).toBeNull()
  })

  it('manager แตะบัญชี admin ไม่ได้ทุกกรณี', () => {
    expect(checkUpdate(manager, admin, { displayName: 'x' })).toBe(RULE_ERROR.ADMIN_TARGET)
  })

  it('manager ตั้งคนอื่นเป็น admin ไม่ได้', () => {
    expect(checkUpdate(manager, staff, { role: 'admin' })).toBe(RULE_ERROR.ADMIN_GRANT)
    expect(checkUpdate(admin, staff, { role: 'admin' })).toBeNull()
  })

  it('เปลี่ยนบทบาทหรือระงับตัวเองไม่ได้ แต่เปลี่ยนรหัสผ่านตัวเองได้', () => {
    expect(checkUpdate(admin, admin, { role: 'staff' })).toBe(RULE_ERROR.SELF_ROLE)
    expect(checkUpdate(manager, manager, { banned: true })).toBe(RULE_ERROR.SELF_BAN)
    expect(checkUpdate(manager, manager, { password: 'newpass12' })).toBeNull()
  })

  it('บทบาทอื่นแก้ไม่ได้ และต้องมีอย่างน้อยหนึ่งช่องที่เปลี่ยน', () => {
    expect(checkUpdate(staff, staff, { displayName: 'x' })).toBe(RULE_ERROR.FORBIDDEN)
    expect(checkUpdate(admin, staff, {})).toBe(RULE_ERROR.NOTHING_TO_CHANGE)
    expect(checkUpdate(admin, staff, { email: undefined })).toBe(RULE_ERROR.NOTHING_TO_CHANGE)
  })

  it('ตรวจรูปแบบค่าที่เปลี่ยน', () => {
    expect(checkUpdate(admin, staff, { email: 'bad' })).toBe(RULE_ERROR.INVALID_EMAIL)
    expect(checkUpdate(admin, staff, { password: 'short' })).toBe(RULE_ERROR.INVALID_PASSWORD)
    expect(checkUpdate(admin, staff, { role: 'owner' })).toBe(RULE_ERROR.INVALID_ROLE)
    expect(checkUpdate(admin, staff, { banned: 'yes' })).toBe(RULE_ERROR.FORBIDDEN)
  })
})

describe('ตัวช่วย', () => {
  it('normalizeEmail ตัดช่องว่างและเป็นตัวเล็ก', () => {
    expect(normalizeEmail('  A@TTV.com ')).toBe('a@ttv.com')
  })

  it('isBanned ดูว่า banned_until อยู่ในอนาคต', () => {
    const now = Date.parse('2026-12-14T00:00:00Z')
    expect(isBanned(null, now)).toBe(false)
    expect(isBanned('2126-12-14T00:00:00Z', now)).toBe(true)
    expect(isBanned('2026-12-13T00:00:00Z', now)).toBe(false)
  })
})
