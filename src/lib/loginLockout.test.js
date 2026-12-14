import { describe, expect, it } from 'vitest'
import {
  LOCK_MS,
  MAX_FAILS,
  STORAGE_KEY,
  clearEmail,
  failsLeft,
  formatRemaining,
  loadState,
  lockRemainingMs,
  recordFailure,
  saveState,
} from './loginLockout.js'

const EMAIL = 'Staff@Example.com '
const T0 = 1_000_000

function failTimes(n, state = {}, at = T0) {
  let s = state
  for (let i = 0; i < n; i += 1) s = recordFailure(s, EMAIL, at)
  return s
}

describe('loginLockout', () => {
  it('ผิด 2 ครั้งยังไม่ล็อก และเหลือโอกาส 1 ครั้ง', () => {
    const s = failTimes(2)
    expect(lockRemainingMs(s, EMAIL, T0)).toBe(0)
    expect(failsLeft(s, EMAIL)).toBe(1)
  })

  it('ผิดครบ 3 ครั้งล็อก 5 นาที', () => {
    const s = failTimes(MAX_FAILS)
    expect(LOCK_MS).toBe(5 * 60 * 1000)
    expect(lockRemainingMs(s, EMAIL, T0)).toBe(LOCK_MS)
    expect(lockRemainingMs(s, EMAIL, T0 + LOCK_MS - 1000)).toBe(1000)
    expect(lockRemainingMs(s, EMAIL, T0 + LOCK_MS)).toBe(0)
  })

  it('อีเมลไม่สนตัวพิมพ์และช่องว่าง', () => {
    const s = failTimes(MAX_FAILS)
    expect(lockRemainingMs(s, 'staff@example.com', T0)).toBe(LOCK_MS)
    expect(lockRemainingMs(s, 'other@example.com', T0)).toBe(0)
  })

  it('หมดเวลาล็อกแล้วนับใหม่ ต้องผิดอีก 3 ครั้งจึงล็อกอีก', () => {
    const after = T0 + LOCK_MS
    let s = failTimes(MAX_FAILS)
    s = failTimes(2, s, after)
    expect(lockRemainingMs(s, EMAIL, after)).toBe(0)
    s = failTimes(1, s, after)
    expect(lockRemainingMs(s, EMAIL, after)).toBe(LOCK_MS)
  })

  it('เข้าสู่ระบบสำเร็จล้างตัวนับ', () => {
    const s = clearEmail(failTimes(2), EMAIL)
    expect(failsLeft(s, EMAIL)).toBe(MAX_FAILS)
  })

  it('formatRemaining แสดงนาที:วินาที ปัดวินาทีขึ้น', () => {
    expect(formatRemaining(LOCK_MS)).toBe('5:00')
    expect(formatRemaining(65_500)).toBe('1:06')
    expect(formatRemaining(1)).toBe('0:01')
  })

  it('บันทึกและอ่านจาก storage ได้ ข้อมูลเสียคืน {}', () => {
    const mem = new Map()
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
    const s = failTimes(MAX_FAILS)
    saveState(s, storage)
    expect(loadState(storage)).toEqual(s)
    mem.set(STORAGE_KEY, '{bad')
    expect(loadState(storage)).toEqual({})
    expect(loadState(null)).toEqual({})
  })
})
