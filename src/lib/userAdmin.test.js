import { describe, expect, it } from 'vitest'
import { buildChanges, describeLog, invokeManageUsers, randomPassword } from './userAdmin.js'

const user = { id: 'u1', email: 'staff01@ttv.com', displayName: 'Staff01', role: 'staff', banned: false }
const formOf = (over = {}) => ({ displayName: 'Staff01', role: 'staff', email: 'staff01@ttv.com', password: '', banned: false, ...over })

describe('buildChanges', () => {
  it('ไม่ได้แก้อะไร = ว่าง', () => {
    expect(buildChanges(user, formOf())).toEqual({})
  })

  it('ส่งเฉพาะช่องที่เปลี่ยน อีเมลเทียบแบบไม่สนตัวพิมพ์', () => {
    expect(buildChanges(user, formOf({ email: ' STAFF01@ttv.com ' }))).toEqual({})
    expect(buildChanges(user, formOf({ email: 'real@gmail.com', role: 'store_qc' }))).toEqual({
      email: 'real@gmail.com',
      role: 'store_qc',
    })
  })

  it('รหัสผ่านว่าง = ไม่เปลี่ยน ใส่แล้วส่งไป', () => {
    expect(buildChanges(user, formOf({ password: 'newpass12' }))).toEqual({ password: 'newpass12' })
  })

  it('ชื่อตัดช่องว่าง และสถานะระงับ', () => {
    expect(buildChanges(user, formOf({ displayName: ' ใหม่ ', banned: true }))).toEqual({ displayName: 'ใหม่', banned: true })
  })
})

describe('describeLog', () => {
  const labels = { staff: 'พนักงาน', store_qc: 'Store/QC' }

  it('สร้างบัญชี / อีเมล / รหัสผ่าน / ระงับ', () => {
    expect(describeLog({ action: 'create', detail: { email: 'a@b.co', role: 'staff' } }, labels)).toBe('สร้างบัญชี a@b.co (พนักงาน)')
    expect(describeLog({ action: 'email', detail: { from: 'a@b.co', email: 'c@d.co' } })).toBe('อีเมล a@b.co → c@d.co')
    expect(describeLog({ action: 'password', detail: {} })).toBe('ตั้งรหัสผ่านใหม่')
    expect(describeLog({ action: 'ban', detail: {} })).toBe('ระงับบัญชี')
    expect(describeLog({ action: 'unban', detail: {} })).toBe('เปิดใช้บัญชี')
  })

  it('แก้ชื่อและบทบาทพร้อมกัน', () => {
    expect(
      describeLog({ action: 'profile', detail: { from: 'A', displayName: 'B', fromRole: 'staff', role: 'store_qc' } }, labels),
    ).toBe('ชื่อ "A" → "B", บทบาท พนักงาน → Store/QC')
  })
})

describe('randomPassword', () => {
  it('ยาวตามกำหนดและไม่มีตัวที่สับสนง่าย', () => {
    const pw = randomPassword(40)
    expect(pw).toHaveLength(40)
    expect(pw).not.toMatch(/[0O1lI]/)
  })
})

describe('invokeManageUsers', () => {
  it('สำเร็จคืน data', async () => {
    const client = { functions: { invoke: async () => ({ data: { ok: true }, error: null }) } }
    expect(await invokeManageUsers(client, { action: 'list' })).toEqual({ data: { ok: true }, error: null })
  })

  it('ฟังก์ชันตอบ error คืนข้อความไทยจาก body', async () => {
    const context = { json: async () => ({ error: 'รหัสผ่านของคุณไม่ถูกต้อง' }) }
    const client = { functions: { invoke: async () => ({ data: null, error: { name: 'FunctionsHttpError', context } }) } }
    expect(await invokeManageUsers(client, { action: 'update' })).toEqual({ data: null, error: 'รหัสผ่านของคุณไม่ถูกต้อง' })
  })

  it('ต่อเซิร์ฟเวอร์ไม่ได้', async () => {
    const client = { functions: { invoke: async () => ({ data: null, error: { name: 'FunctionsFetchError', message: 'x' } }) } }
    const { error } = await invokeManageUsers(client, { action: 'list' })
    expect(error).toMatch(/เชื่อมต่อ/)
  })
})
