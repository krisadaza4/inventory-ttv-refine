import { describe, expect, it } from 'vitest'
import { MOBILE_MAX, PAGE, getMenu, getMobileMenu, getPageInfo } from './menu.js'
import { ROLE } from './roles.js'

const pagesOf = (menu) => menu.flatMap((group) => group.items.map((item) => item.page))

describe('getMenu', () => {
  it('admin เห็นทุกหน้า แบ่ง 2 กลุ่ม', () => {
    const menu = getMenu(ROLE.ADMIN)
    expect(menu.map((group) => group.label)).toEqual(['งานประจำวัน', 'ผู้ดูแล'])
    expect(pagesOf(menu)).toEqual([
      PAGE.PRODUCTS, PAGE.SHELF, PAGE.MOVE, PAGE.ADJUST, PAGE.HISTORY, PAGE.SALES, PAGE.COST, PAGE.MANAGE, PAGE.USERS,
    ])
  })

  it('Store/QC เห็นทุกหน้าเหมือน admin ยกเว้นจัดการผู้ใช้และต้นทุนสินค้า', () => {
    expect(pagesOf(getMenu(ROLE.STORE_QC))).toEqual(
      pagesOf(getMenu(ROLE.ADMIN)).filter((p) => p !== PAGE.USERS && p !== PAGE.COST),
    )
  })

  it('ต้นทุนสินค้า: เห็นเฉพาะ Developer, MD และฝ่ายบัญชี', () => {
    const withCost = Object.values(ROLE).filter((role) => pagesOf(getMenu(role)).includes(PAGE.COST))
    expect(withCost.sort()).toEqual([ROLE.ACCOUNTING, ROLE.ADMIN, ROLE.MANAGER].sort())
    expect(pagesOf(getMenu('owner'))).not.toContain(PAGE.COST)
  })

  it('กรรมการผู้จัดการ (MD) ดูอย่างเดียว + จัดการผู้ใช้ ไม่เห็นหน้ารับเข้า/เบิกออกและจัดการสินค้า', () => {
    const menu = getMenu(ROLE.MANAGER)
    expect(menu.map((group) => group.label)).toEqual(['งานประจำวัน', 'ผู้ดูแล'])
    expect(pagesOf(menu)).toEqual([PAGE.PRODUCTS, PAGE.SHELF, PAGE.HISTORY, PAGE.SALES, PAGE.COST, PAGE.USERS])
  })

  it('ทุกแผนก (การตลาด บุคคล ขาย จัดซื้อ ผลิต ซ่อมบำรุง) ดูอย่างเดียว ไม่เห็นกลุ่มผู้ดูแล', () => {
    for (const role of [ROLE.MARKETING, ROLE.HR, ROLE.SALES, ROLE.PURCHASING, ROLE.PRODUCTION, ROLE.MAINTENANCE]) {
      const menu = getMenu(role)
      expect(menu.map((group) => group.label)).toEqual(['งานประจำวัน'])
      expect(pagesOf(menu)).toEqual([PAGE.PRODUCTS, PAGE.SHELF, PAGE.HISTORY, PAGE.SALES])
    }
  })

  it('ฝ่ายบัญชี ดูอย่างเดียว + ต้นทุนสินค้า', () => {
    const menu = getMenu(ROLE.ACCOUNTING)
    expect(menu.map((group) => group.label)).toEqual(['งานประจำวัน'])
    expect(pagesOf(menu)).toEqual([PAGE.PRODUCTS, PAGE.SHELF, PAGE.HISTORY, PAGE.SALES, PAGE.COST])
  })

  it('staff ไม่เห็นกลุ่มผู้ดูแลและหน้าปรับยอด', () => {
    const menu = getMenu(ROLE.STAFF)
    expect(menu.map((group) => group.label)).toEqual(['งานประจำวัน'])
    expect(pagesOf(menu)).toEqual([PAGE.PRODUCTS, PAGE.SHELF, PAGE.MOVE, PAGE.HISTORY, PAGE.SALES])
  })

  it('บทบาทไม่รู้จัก ดูอย่างเดียว ไม่เห็นหน้าบันทึกและหน้าจัดการ', () => {
    expect(pagesOf(getMenu('owner'))).toEqual([PAGE.PRODUCTS, PAGE.SHELF, PAGE.HISTORY, PAGE.SALES])
  })
})

describe('getPageInfo', () => {
  it('คืนชื่อหน้าและกลุ่มสำหรับ breadcrumb', () => {
    expect(getPageInfo(PAGE.MANAGE)).toMatchObject({ label: 'จัดการสินค้า', group: 'ผู้ดูแล' })
    expect(getPageInfo(PAGE.PRODUCTS)).toMatchObject({ label: 'สินค้าคงคลัง', group: 'งานประจำวัน' })
    expect(getPageInfo(PAGE.SHELF)).toMatchObject({ label: 'ผังชั้นวาง', group: 'งานประจำวัน' })
    expect(getPageInfo(PAGE.ADJUST)).toMatchObject({ label: 'ปรับยอดสินค้า', group: 'งานประจำวัน' })
    expect(getPageInfo(PAGE.USERS)).toMatchObject({ label: 'จัดการผู้ใช้', group: 'ผู้ดูแล' })
  })
})

describe('getMobileMenu', () => {
  const pages = (items) => items.map((item) => item.page)

  it('Developer: 4 ปุ่มหลัก + เมนูที่เหลืออยู่ใน ⋯ เพิ่มเติม', () => {
    const { primary, more } = getMobileMenu(ROLE.ADMIN)
    expect(pages(primary)).toEqual([PAGE.PRODUCTS, PAGE.MOVE, PAGE.HISTORY, PAGE.SALES])
    expect(pages(more)).toEqual([PAGE.SHELF, PAGE.ADJUST, PAGE.COST, PAGE.MANAGE, PAGE.USERS])
  })

  it('MD: 4 ปุ่มหลัก + ต้นทุน และจัดการผู้ใช้อยู่ใน ⋯', () => {
    const { primary, more } = getMobileMenu(ROLE.MANAGER)
    expect(pages(primary)).toEqual([PAGE.PRODUCTS, PAGE.SHELF, PAGE.HISTORY, PAGE.SALES])
    expect(pages(more)).toEqual([PAGE.COST, PAGE.USERS])
  })

  it('Store/QC: ⋯ มีผัง ปรับยอด จัดการ', () => {
    expect(pages(getMobileMenu(ROLE.STORE_QC).more)).toEqual([PAGE.SHELF, PAGE.ADJUST, PAGE.MANAGE])
  })

  it('บทบาทที่มีไม่เกิน 5 เมนู แสดงครบ ไม่มีปุ่ม ⋯', () => {
    for (const role of [ROLE.ACCOUNTING, ROLE.STAFF, ROLE.SALES]) {
      const { primary, more } = getMobileMenu(role)
      expect(more).toEqual([])
      expect(pages(primary)).toEqual(pagesOf(getMenu(role)))
      expect(primary.length).toBeLessThanOrEqual(MOBILE_MAX)
    }
  })
})
