import { describe, expect, it } from 'vitest'
import { SUBCATEGORIES, categoryLabel, hasSubcategories, listSubcategories } from './subcategory.js'
import { filterProducts, sortProducts } from './stockRules.js'
import { toProduct, toProductRow } from './mappers.js'

const products = [
  { sku: 'A', name: 'A', category: 'อะไหล่', subcategory: 'เตากล่อง', onHand: 1, reorderPoint: 0 },
  { sku: 'B', name: 'B', category: 'อะไหล่', subcategory: 'เครื่องใช้ไฟฟ้า', onHand: 1, reorderPoint: 0 },
  { sku: 'C', name: 'C', category: 'สินค้าออนไลน์', subcategory: 'เตากล่อง', onHand: 1, reorderPoint: 0 },
  { sku: 'D', name: 'D', category: 'บรรจุภัณฑ์', subcategory: '', onHand: 1, reorderPoint: 0 },
]

describe('subcategory', () => {
  it('มี 7 หมวดย่อย ใช้กับสินค้าออนไลน์และอะไหล่เท่านั้น', () => {
    expect(SUBCATEGORIES).toHaveLength(7)
    expect(hasSubcategories('อะไหล่')).toBe(true)
    expect(hasSubcategories('สินค้าออนไลน์')).toBe(true)
    expect(hasSubcategories('บรรจุภัณฑ์')).toBe(false)
    expect(hasSubcategories('')).toBe(false)
  })

  it('ตัวเลือกหมวดย่อย: ชุดมาตรฐาน + ค่าอื่นที่พิมพ์เพิ่มในหมวดนั้น', () => {
    expect(listSubcategories(products, 'บรรจุภัณฑ์')).toEqual([])
    const extra = [...products, { category: 'อะไหล่', subcategory: 'อื่น ๆ' }]
    expect(listSubcategories(extra, 'อะไหล่')).toEqual([...SUBCATEGORIES, 'อื่น ๆ'])
    expect(listSubcategories(extra, 'สินค้าออนไลน์')).toEqual(SUBCATEGORIES)
  })

  it('ข้อความหมวดหมู่', () => {
    expect(categoryLabel(products[0])).toBe('อะไหล่ › เตากล่อง')
    expect(categoryLabel(products[3])).toBe('บรรจุภัณฑ์')
  })

  it('กรองตามหมวดหมู่และหมวดย่อย', () => {
    const skus = (list) => list.map((p) => p.sku)
    expect(skus(filterProducts(products, { category: 'อะไหล่', subcategory: 'เตากล่อง' }))).toEqual(['A'])
    expect(skus(filterProducts(products, { subcategory: 'เตากล่อง' }))).toEqual(['A', 'C'])
    expect(skus(filterProducts(products, { category: 'อะไหล่', subcategory: '' }))).toEqual(['A', 'B'])
  })

  it('เรียงหมวดหมู่ต่อด้วยหมวดย่อย', () => {
    const parts = products.slice(0, 2)
    expect(sortProducts(parts, 'category', 'asc').map((p) => p.sku)).toEqual(['B', 'A'])
  })

  it('mapper อ่านและส่ง subcategory ไม่ส่งมา = ไม่แก้ค่าเดิม', () => {
    expect(toProduct({ id: 1, sku: 'A', category: 'อะไหล่', subcategory: 'เตาKB' }).subcategory).toBe('เตาKB')
    expect(toProduct({ id: 1, sku: 'A', category: 'อะไหล่' }).subcategory).toBe('')
    expect(toProductRow({ sku: 'A', category: 'อะไหล่', subcategory: ' เตาKB ' }).subcategory).toBe('เตาKB')
    expect('subcategory' in toProductRow({ sku: 'A', category: 'อะไหล่' })).toBe(false)
  })
})
