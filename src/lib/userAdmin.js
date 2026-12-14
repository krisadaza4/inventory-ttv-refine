// หน้าจัดการผู้ใช้: เรียก Edge Function manage-users และตัวช่วยของฟอร์ม
// กติกาสิทธิ์อยู่ที่ supabase/functions/manage-users/rules.js (ใช้ร่วมกับเซิร์ฟเวอร์)
import { normalizeEmail } from '../../supabase/functions/manage-users/rules.js'
import { ERROR_MESSAGE, toThaiError } from './supabaseErrors.js'

export const FUNCTION_NAME = 'manage-users'

// เรียก Edge Function คืน { data, error } error เป็นข้อความไทยเสมอ ไม่โยนต่อ
export async function invokeManageUsers(client, body) {
  try {
    const { data, error } = await client.functions.invoke(FUNCTION_NAME, { body })
    if (!error) return { data, error: null }
    // FunctionsHttpError: ข้อความไทยจากฟังก์ชันอยู่ใน body ของ response
    const response = error.context
    if (response && typeof response.json === 'function') {
      try {
        const payload = await response.json()
        if (payload?.error) return { data: null, error: payload.error }
      } catch {
        // body ไม่ใช่ JSON ใช้ข้อความทั่วไป
      }
    }
    if (error.name === 'FunctionsFetchError') return { data: null, error: ERROR_MESSAGE.NETWORK }
    return { data: null, error: toThaiError(error) }
  } catch (thrown) {
    return { data: null, error: toThaiError(thrown) }
  }
}

// ฟอร์มแก้ไข -> เฉพาะช่องที่เปลี่ยนจริง (ช่องรหัสผ่านว่าง = ไม่เปลี่ยน)
export function buildChanges(user, form) {
  const changes = {}
  const name = form.displayName.trim()
  if (name !== (user.displayName ?? '')) changes.displayName = name
  if (form.role !== user.role) changes.role = form.role
  const email = normalizeEmail(form.email)
  if (email !== normalizeEmail(user.email)) changes.email = email
  if (form.password) changes.password = form.password
  if (form.banned !== user.banned) changes.banned = form.banned
  return changes
}

// ข้อความในตารางประวัติ
export function describeLog(entry, roleLabel = {}) {
  const d = entry.detail ?? {}
  const role = (r) => roleLabel[r] ?? r
  switch (entry.action) {
    case 'create':
      return `สร้างบัญชี ${d.email ?? ''} (${role(d.role)})`
    case 'profile': {
      const parts = []
      if (d.displayName !== undefined) parts.push(`ชื่อ "${d.from ?? '-'}" → "${d.displayName}"`)
      if (d.role !== undefined) parts.push(`บทบาท ${role(d.fromRole) ?? '-'} → ${role(d.role)}`)
      return parts.join(', ') || 'แก้ข้อมูล'
    }
    case 'email':
      return `อีเมล ${d.from ?? '-'} → ${d.email}`
    case 'password':
      return 'ตั้งรหัสผ่านใหม่'
    case 'ban':
      return 'ระงับบัญชี'
    case 'unban':
      return 'เปิดใช้บัญชี'
    default:
      return entry.action
  }
}

// สุ่มรหัสผ่านเริ่มต้น 12 ตัว (ตัดตัวที่สับสนง่ายอย่าง 0/O, 1/l/I ออก)
const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
export function randomPassword(length = 12, cryptoObj = globalThis.crypto) {
  const bytes = new Uint32Array(length)
  cryptoObj.getRandomValues(bytes)
  return Array.from(bytes, (n) => PASSWORD_CHARS[n % PASSWORD_CHARS.length]).join('')
}
