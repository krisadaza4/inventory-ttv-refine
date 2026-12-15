import { describe, expect, it } from 'vitest'
import { toMovement, toProduct, toProductRow, toProfile, visibleNote } from './mappers.js'

describe('toProduct', () => {
  it('แปลงแถวจาก product_stock และแปลง numeric เป็นตัวเลข', () => {
    const row = {
      id: 'p1',
      sku: 'DR-001',
      barcode: null,
      name: 'น้ำดื่ม',
      category: 'เครื่องดื่ม',
      unit: 'ขวด',
      reorder_point: '5.00',
      active: true,
      on_hand: '12.50',
      image_path: 'p1/1.jpg',
      location: 'แลค A4',
      avg_monthly_sales: '64.75',
      repair_qty: '800.00',
      legacy_sku: 'GL-101 R',
    }
    expect(toProduct(row)).toEqual({
      id: 'p1',
      sku: 'DR-001',
      barcode: null,
      name: 'น้ำดื่ม',
      category: 'เครื่องดื่ม',
      subcategory: '',
      unit: 'ขวด',
      reorderPoint: 5,
      active: true,
      onHand: 12.5,
      repairQty: 800,
      legacySku: 'GL-101 R',
      imagePath: 'p1/1.jpg',
      location: 'แลค A4',
      avgMonthlySales: 64.75,
    })
  })

  it('ไม่มีรูป imagePath เป็น null, ไม่มีโลเคชั่นเป็นข้อความว่าง', () => {
    const product = toProduct({ id: 'p2', reorder_point: 0, on_hand: 0, location: null })
    expect(product.imagePath).toBeNull()
    expect(product.location).toBe('')
    expect(product.avgMonthlySales).toBeNull()
  })
})

describe('toProductRow', () => {
  const product = {
    id: 'p1',
    sku: ' DR-001 ',
    barcode: ' 885 ',
    name: ' น้ำดื่ม ',
    category: ' เครื่องดื่ม ',
    unit: ' ขวด ',
    location: ' แลค A4 ',
    reorderPoint: '5',
    active: false,
    onHand: 10,
    createdAt: 'x',
  }

  it('ส่งเฉพาะคอลัมน์ที่ grant ไว้ (ไม่มี id, active, on_hand, created_at)', () => {
    expect(Object.keys(toProductRow(product)).sort()).toEqual([
      'barcode',
      'category',
      'location',
      'name',
      'reorder_point',
      'sku',
      'unit',
    ])
  })

  it('ตัดช่องว่างและแปลงจุดสั่งซื้อเป็นตัวเลข', () => {
    expect(toProductRow(product)).toEqual({
      sku: 'DR-001',
      barcode: '885',
      name: 'น้ำดื่ม',
      category: 'เครื่องดื่ม',
      unit: 'ขวด',
      reorder_point: 5,
      location: 'แลค A4',
    })
  })

  it('บาร์โค้ดว่างส่งเป็น null (ไม่ชน unique และ check)', () => {
    expect(toProductRow({ ...product, barcode: '  ' }).barcode).toBeNull()
    expect(toProductRow({ ...product, barcode: undefined }).barcode).toBeNull()
  })

  it('ยอดขายเฉลี่ย: ไม่ส่งมาไม่แก้, null ล้างค่า, ข้อความแปลงเป็นตัวเลข', () => {
    expect(toProductRow(product)).not.toHaveProperty('avg_monthly_sales')
    expect(toProductRow({ ...product, avgMonthlySales: null }).avg_monthly_sales).toBeNull()
    expect(toProductRow({ ...product, avgMonthlySales: '64.75' }).avg_monthly_sales).toBe(64.75)
  })

  it('โลเคชั่นว่างส่งเป็น null', () => {
    expect(toProductRow({ ...product, location: ' ' }).location).toBeNull()
    expect(toProductRow({ ...product, location: undefined }).location).toBeNull()
  })

  it('จุดสั่งซื้อว่างเป็น 0', () => {
    expect(toProductRow({ ...product, reorderPoint: '' }).reorder_point).toBe(0)
  })
})

describe('toMovement', () => {
  const row = {
    id: 'm1',
    product_id: 'p1',
    type: 'out',
    quantity: '2.50',
    movement_date: '2026-09-29',
    note: null,
    created_by: 'u1',
    created_at: '2026-09-29T03:00:00Z',
    product: { name: 'น้ำดื่ม', sku: 'DR-001', unit: 'ขวด', category: 'เครื่องดื่ม' },
    recorder: { display_name: 'สมชาย' },
  }

  it('แปลงแถวพร้อมข้อมูลสินค้าและผู้บันทึก', () => {
    expect(toMovement(row)).toEqual({
      id: 'm1',
      productId: 'p1',
      type: 'out',
      quantity: 2.5,
      movementDate: '2026-09-29',
      note: null,
      createdBy: 'u1',
      createdAt: '2026-09-29T03:00:00Z',
      productName: 'น้ำดื่ม',
      productSku: 'DR-001',
      unit: 'ขวด',
      productCategory: 'เครื่องดื่ม',
      recordedByName: 'สมชาย',
    })
  })

  it('แถวจาก record_movement ไม่มีข้อมูลที่ join มา ได้ค่าว่าง', () => {
    const { product: _p, recorder: _r, ...plain } = row
    const movement = toMovement(plain)
    expect(movement.productName).toBe('')
    expect(movement.recordedByName).toBe('')
    expect(movement.productCategory).toBe('')
  })

})

describe('toProfile', () => {
  it('แปลงแถว profiles', () => {
    expect(toProfile({ id: 'u1', display_name: 'สมชาย', role: 'admin' })).toEqual({
      id: 'u1',
      displayName: 'สมชาย',
      role: 'admin',
    })
  })

  it('ไม่มีแถว คืน null', () => {
    expect(toProfile(null)).toBeNull()
  })
})

describe('visibleNote', () => {
  it('ซ่อนหมายเหตุอัตโนมัติจากการนำเข้ายอดเริ่มต้น', () => {
    expect(visibleNote('ยอดเริ่มต้นจากไฟล์ 5-เตา KB นำเข้า.xlsx (ของดี 633, รอซ่อม 0)')).toBe('')
    expect(toMovement({ note: 'ยอดเริ่มต้นจากไฟล์ a.xlsx (ของดี 1, รอซ่อม 0)' }).note).toBe('')
  })

  it('หมายเหตุอื่นแสดงตามเดิม', () => {
    expect(visibleNote('ชิ้นส่วนชำรุด')).toBe('ชิ้นส่วนชำรุด')
    expect(visibleNote('นับสต็อก ยอดเริ่มต้นจากไฟล์')).toBe('นับสต็อก ยอดเริ่มต้นจากไฟล์')
    expect(visibleNote(null)).toBeNull()
  })
})
