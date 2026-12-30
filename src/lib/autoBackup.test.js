import { describe, expect, it } from 'vitest'
import {
  backupFileLabel,
  backupHealth,
  downloadFileName,
  formatBytes,
  offsiteHealth,
  parseBackupPath,
  sortBackupFiles,
  storageLocation,
  toBackupLog,
  toOffsiteLog,
} from './autoBackup.js'

const okLog = toBackupLog({ id: 1, created_at: '2026-12-08T11:00:05Z', status: 'ok', verified: true })

describe('backupHealth', () => {
  it('ยังไม่มีรายการ เตือน', () => {
    expect(backupHealth(null)).toMatchObject({ level: 'warn' })
  })

  it('สำเร็จภายใน 30 ชั่วโมง ปกติ แสดงเวลาไทย', () => {
    const health = backupHealth(okLog, new Date('2026-12-09T09:00:00Z'))
    expect(health.level).toBe('ok')
    expect(health.text).toMatch('8 ธ.ค. 2569 18:00')
  })

  it('เกิน 30 ชั่วโมง เตือนว่าระบบอาจไม่ทำงาน', () => {
    expect(backupHealth(okLog, new Date('2026-12-09T18:00:00Z')).level).toBe('warn')
  })

  it('ครั้งล่าสุดผิดพลาด แสดงข้อความผิดพลาด', () => {
    const failed = toBackupLog({ id: 2, created_at: '2026-12-08T11:00:05Z', status: 'error', error: 'ดึงตารางไม่สำเร็จ' })
    expect(backupHealth(failed, new Date('2026-12-08T12:00:00Z'))).toMatchObject({ level: 'error' })
    expect(backupHealth(failed).text).toMatch('ดึงตารางไม่สำเร็จ')
  })
})

describe('ชื่อไฟล์', () => {
  it('อ่านชั้นและวันที่จาก path', () => {
    expect(parseBackupPath('monthly/2026-12.json.gz')).toEqual({ tier: 'monthly', key: '2026-12', cost: false })
    expect(parseBackupPath('daily/2026-12-08.json.gz')).toEqual({ tier: 'daily', key: '2026-12-08', cost: false })
    expect(parseBackupPath('other/x.txt')).toBeNull()
  })

  it('ชื่อที่แสดงเป็น พ.ศ.', () => {
    expect(backupFileLabel('monthly/2026-12.json.gz')).toBe('ธันวาคม 2569')
    expect(backupFileLabel('weekly/2026-12-13.json.gz')).toBe('13 ธ.ค. 2569')
  })

  it('ชื่อไฟล์ดาวน์โหลดบอกชั้นและวันที่', () => {
    expect(downloadFileName('monthly/2026-12.json.gz')).toBe('ttv-backup-monthly-2026-12.json.gz')
  })

  it('ไฟล์ราคาทุน (cost-) อยู่คนละ bucket และชื่อไฟล์ต่างกัน', () => {
    expect(parseBackupPath('cost-daily/2026-12-30.json.gz')).toEqual({ tier: 'daily', key: '2026-12-30', cost: true })
    expect(downloadFileName('cost-daily/2026-12-30.json.gz')).toBe('ttv-cost-backup-daily-2026-12-30.json.gz')
    expect(storageLocation('cost-daily/2026-12-30.json.gz')).toEqual({ bucket: 'cost-backups', path: 'daily/2026-12-30.json.gz' })
    expect(storageLocation('daily/2026-12-30.json.gz')).toEqual({ bucket: 'backups', path: 'daily/2026-12-30.json.gz' })
  })
})

describe('sortBackupFiles', () => {
  it('รายเดือนก่อน แล้วรายสัปดาห์ รายวัน ใหม่สุดก่อนในแต่ละชั้น', () => {
    const files = [
      { tier: 'daily', path: 'daily/2026-12-07.json.gz' },
      { tier: 'monthly', path: 'monthly/2026-11.json.gz' },
      { tier: 'daily', path: 'daily/2026-12-08.json.gz' },
      { tier: 'weekly', path: 'weekly/2026-12-06.json.gz' },
      { tier: 'monthly', path: 'monthly/2026-12.json.gz' },
    ]
    expect(sortBackupFiles(files).map((f) => f.path)).toEqual([
      'monthly/2026-12.json.gz',
      'monthly/2026-11.json.gz',
      'weekly/2026-12-06.json.gz',
      'daily/2026-12-08.json.gz',
      'daily/2026-12-07.json.gz',
    ])
  })
})

describe('formatBytes', () => {
  it('แสดงหน่วยที่อ่านง่าย', () => {
    expect(formatBytes(155058)).toBe('151 KB')
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB')
    expect(formatBytes(null)).toBe('')
  })
})

describe('offsiteHealth', () => {
  const log = (row) => toOffsiteLog({ id: 1, created_at: '2026-12-10T12:00:00Z', ...row })

  it('ยังไม่เคยตั้งค่า คืน null (ใช้การเตือนแบบเดิม)', () => {
    expect(offsiteHealth(null)).toBeNull()
  })

  it('สำเร็จล่าสุด ปกติ', () => {
    expect(offsiteHealth(log({ status: 'ok' }), new Date('2026-12-11T12:00:00Z'))).toMatchObject({ level: 'ok' })
  })

  it('ยังคัดลอกรูปไม่ครบ ปกติ แสดงจำนวนที่เหลือ', () => {
    const health = offsiteHealth(log({ status: 'partial', images_remaining: 120 }), new Date('2026-12-10T12:05:00Z'))
    expect(health.level).toBe('ok')
    expect(health.text).toMatch('120')
  })

  it('เกิน 54 ชั่วโมง เตือน', () => {
    expect(offsiteHealth(log({ status: 'ok' }), new Date('2026-12-12T19:00:00Z')).level).toBe('warn')
  })

  it('ผิดพลาด แสดงข้อความ', () => {
    const health = offsiteHealth(log({ status: 'error', error: 'offsite-export 500' }), new Date('2026-12-10T12:05:00Z'))
    expect(health).toMatchObject({ level: 'error' })
    expect(health.text).toMatch('offsite-export 500')
  })
})
