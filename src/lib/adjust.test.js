import { describe, expect, it } from 'vitest'
import { ADJUST_REASONS, adjustQuantity } from './adjust.js'

describe('adjustQuantity', () => {
  it('เพิ่มยอดคืนค่าบวก ลดยอดคืนค่าลบ', () => {
    expect(adjustQuantity('add', '5')).toBe(5)
    expect(adjustQuantity('remove', '2.5')).toBe(-2.5)
    expect(adjustQuantity('add', ' 3 ')).toBe(3)
  })

  it('จำนวนไม่ถูกต้องคืน null', () => {
    for (const bad of ['', '0', '0.00', '-3', 'abc', '1.234', null]) {
      expect(adjustQuantity('add', bad)).toBeNull()
    }
    expect(adjustQuantity('other', '3')).toBeNull()
  })

  it('มีเหตุผลที่ใช้บ่อยให้เลือก', () => {
    expect(ADJUST_REASONS.length).toBeGreaterThan(0)
  })
})
