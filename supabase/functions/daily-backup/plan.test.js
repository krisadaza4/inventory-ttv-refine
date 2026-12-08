import { describe, expect, it } from 'vitest'
import { BACKUP_FORMAT, BACKUP_VERSION, backupTargets, bangkokDate, namesToPrune, verifyBackup } from './plan.js'

const HAS_FILES = { weekly: ['2026-12-06.json.gz'], monthly: ['2026-12.json.gz'] }

describe('bangkokDate', () => {
  it('11:00 UTC คือ 18:00 วันเดียวกันในไทย', () => {
    expect(bangkokDate(new Date('2026-12-08T11:00:00Z'))).toEqual({ iso: '2026-12-08', month: '2026-12', day: 8, weekday: 2 })
  })

  it('หลัง 17:00 UTC ข้ามเป็นวันถัดไปในไทย', () => {
    expect(bangkokDate(new Date('2026-12-31T17:30:00Z'))).toMatchObject({ iso: '2027-01-01', month: '2027-01', day: 1 })
  })
})

describe('backupTargets', () => {
  it('วันธรรมดา เขียนเฉพาะรายวัน', () => {
    expect(backupTargets(new Date('2026-12-08T11:00:00Z'), HAS_FILES)).toEqual([
      { tier: 'daily', path: 'daily/2026-12-08.json.gz' },
    ])
  })

  it('วันอาทิตย์ เขียนรายสัปดาห์เพิ่ม', () => {
    expect(backupTargets(new Date('2026-12-13T11:00:00Z'), HAS_FILES).map((t) => t.path)).toEqual([
      'daily/2026-12-13.json.gz',
      'weekly/2026-12-13.json.gz',
    ])
  })

  it('วันที่ 1 เขียนรายเดือนเพิ่ม', () => {
    expect(backupTargets(new Date('2027-01-01T11:00:00Z'), HAS_FILES).map((t) => t.path)).toEqual([
      'daily/2027-01-01.json.gz',
      'monthly/2027-01.json.gz',
    ])
  })

  it('ครั้งแรกที่ยังไม่มีไฟล์รายสัปดาห์/รายเดือน เขียนทุกชั้นทันที', () => {
    expect(backupTargets(new Date('2026-12-08T11:00:00Z')).map((t) => t.tier)).toEqual(['daily', 'weekly', 'monthly'])
  })
})

describe('namesToPrune', () => {
  it('เก็บไฟล์ใหม่สุดตามจำนวน ลบที่เหลือ', () => {
    const names = ['2026-12-03.json.gz', '2026-12-05.json.gz', '2026-12-04.json.gz', '2026-12-01.json.gz']
    expect(namesToPrune(names, 2)).toEqual(['2026-12-03.json.gz', '2026-12-01.json.gz'])
  })

  it('ไม่ลบไฟล์ที่ไม่ใช่ไฟล์สำรอง และไม่ลบถ้ายังไม่เกิน', () => {
    expect(namesToPrune(['.emptyFolderPlaceholder', '2026-12-01.json.gz'], 1)).toEqual([])
  })
})

describe('verifyBackup', () => {
  const file = { format: BACKUP_FORMAT, version: BACKUP_VERSION, tables: { products: [{}, {}], profiles: [{}] } }

  it('ผ่านเมื่อจำนวนแถวตรงทุกตาราง', () => {
    expect(verifyBackup(file, { products: 2, profiles: 1 })).toBeNull()
  })

  it('ไม่ผ่านเมื่อจำนวนแถวไม่ตรงหรือไม่มีตาราง', () => {
    expect(verifyBackup(file, { products: 3 })).toMatch('products')
    expect(verifyBackup(file, { rack_zones: 0 })).toMatch('rack_zones')
  })

  it('ไม่ผ่านเมื่อรูปแบบไฟล์ผิด', () => {
    expect(verifyBackup({ format: 'x', version: 1 }, {})).toBe('รูปแบบไฟล์ไม่ถูกต้อง')
  })
})
