import { describe, expect, it } from 'vitest'
import { matchesSearch, searchKey } from './searchText.js'
import { searchProducts } from './stockRules.js'

describe('ค้นหาไม่สนเครื่องหมาย -', () => {
  it('ตัด - ออกทั้งคำค้นและรหัส', () => {
    expect(searchKey(' AP-001-A01 ')).toBe('ap001a01')
    expect(matchesSearch(['AP-001-A01'], 'AP001')).toBe(true)
    expect(matchesSearch(['AP-001-A01'], 'ap001a')).toBe(true)
    expect(matchesSearch(['AP-001-A01'], 'AP-001')).toBe(true)
    expect(matchesSearch(['AP-001-A01'], 'AP002')).toBe(false)
    expect(matchesSearch(['AP-001'], '')).toBe(true)
  })

  it('ใช้กับการค้นสินค้าทุกหน้า', () => {
    const products = [
      { id: 1, sku: 'AP-001-A01', name: 'ไส้ฟอกอากาศ' },
      { id: 2, sku: 'LGT-010', name: 'เข็มขัดรัดสาย' },
    ]
    expect(searchProducts(products, 'ap001').map((p) => p.id)).toEqual([1])
    expect(searchProducts(products, 'LGT010').map((p) => p.id)).toEqual([2])
    expect(searchProducts(products, 'ไส้ฟอก').map((p) => p.id)).toEqual([1])
  })
})
