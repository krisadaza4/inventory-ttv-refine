// ล็อกหน้าเข้าสู่ระบบเมื่อกรอกรหัสผ่านผิดติดกัน: ผิดครบ MAX_FAILS ครั้ง (ต่ออีเมล) ต้องรอ LOCK_MS
// เก็บในเบราว์เซอร์ (localStorage) จึงกันการเดารหัสจากหน้าแอปเท่านั้น
// ฝั่งเซิร์ฟเวอร์ Supabase Auth มี rate limit ต่อ IP ของตัวเองอยู่แล้ว
export const MAX_FAILS = 3
export const LOCK_MS = 5 * 60 * 1000
export const STORAGE_KEY = 'ttv-login-lockout'

const keyOf = (email) => String(email ?? '').trim().toLowerCase()

// state = { [email]: { fails, lockedUntil } }
export function lockRemainingMs(state, email, now) {
  const entry = state?.[keyOf(email)]
  if (!entry?.lockedUntil) return 0
  return Math.max(0, entry.lockedUntil - now)
}

// คืน state ใหม่ ผิดครบ MAX_FAILS แล้วเริ่มล็อกและนับใหม่จาก 0
export function recordFailure(state, email, now) {
  const key = keyOf(email)
  const prev = state?.[key]
  // ล็อกรอบก่อนหมดเวลาแล้ว เริ่มนับใหม่
  const base = prev?.lockedUntil && prev.lockedUntil <= now ? { fails: 0, lockedUntil: 0 } : prev ?? { fails: 0, lockedUntil: 0 }
  const fails = base.fails + 1
  const entry = fails >= MAX_FAILS ? { fails: 0, lockedUntil: now + LOCK_MS } : { fails, lockedUntil: base.lockedUntil }
  return { ...state, [key]: entry }
}

export function clearEmail(state, email) {
  const next = { ...state }
  delete next[keyOf(email)]
  return next
}

// จำนวนครั้งที่ยังผิดได้ก่อนโดนล็อก
export function failsLeft(state, email) {
  return MAX_FAILS - (state?.[keyOf(email)]?.fails ?? 0)
}

// "4:05" สำหรับนับถอยหลัง
export function formatRemaining(ms) {
  const total = Math.ceil(ms / 1000)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function loadState(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // โหมดส่วนตัวบางเบราว์เซอร์เขียน localStorage ไม่ได้ ข้ามไป
  }
}
