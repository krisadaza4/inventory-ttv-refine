import { formatThaiDate, formatThaiDateTime } from './dateFormat.js'
import { THAI_MONTH_NAMES } from './thaiCalendar.js'

// สำรองข้อมูลอัตโนมัติ (ฝั่งแอป): ไฟล์อยู่ใน bucket ส่วนตัว "backups" ระบบเขียนทุกวัน 18:00 เวลาไทย
// ดู supabase/migration_auto_backup.sql และ supabase/functions/daily-backup
export const BACKUP_BUCKET = 'backups'
export const BACKUP_TIERS = ['monthly', 'weekly', 'daily']
export const TIER_LABEL = { monthly: 'รายเดือน', weekly: 'รายสัปดาห์', daily: 'รายวัน' }
// ลิงก์ดาวน์โหลดใช้ได้ 60 วินาที (กดแล้วดาวน์โหลดทันที)
export const DOWNLOAD_URL_TTL = 60
// สำรองล่าสุดเก่ากว่านี้ (ชั่วโมง) ถือว่าระบบไม่ได้ทำงาน (รอบปกติห่างกัน 24 ชั่วโมง)
export const STALE_AFTER_HOURS = 30

export const BACKUP_LOG_COLUMNS = 'id, created_at, trigger, status, tiers, paths, size_bytes, row_counts, verified, error'

export function toBackupLog(row) {
  if (!row) return null
  return {
    id: row.id,
    createdAt: row.created_at,
    trigger: row.trigger,
    status: row.status,
    tiers: row.tiers ?? [],
    paths: row.paths ?? [],
    sizeBytes: row.size_bytes ?? null,
    rowCounts: row.row_counts ?? {},
    verified: row.verified === true,
    error: row.error ?? null,
  }
}

// สถานะการสำรองอัตโนมัติจากรายการล่าสุด { level: 'ok' | 'warn' | 'error', text }
export function backupHealth(latest, now = new Date()) {
  if (!latest) return { level: 'warn', text: 'ยังไม่มีการสำรองข้อมูลอัตโนมัติ ระบบจะสำรองครั้งแรกเวลา 18:00 น.' }
  const when = formatThaiDateTime(latest.createdAt)
  if (latest.status !== 'ok') {
    return { level: 'error', text: `สำรองข้อมูลอัตโนมัติไม่สำเร็จ (${when}): ${latest.error ?? 'ไม่ทราบสาเหตุ'}` }
  }
  const hours = (now.getTime() - new Date(latest.createdAt).getTime()) / 3600000
  if (hours > STALE_AFTER_HOURS) {
    return { level: 'warn', text: `สำรองข้อมูลอัตโนมัติครั้งล่าสุด ${when} นานกว่าปกติ ระบบอาจไม่ได้ทำงาน` }
  }
  return { level: 'ok', text: `สำรองข้อมูลอัตโนมัติล่าสุด ${when} (ตรวจไฟล์แล้ว)` }
}

// 'monthly/2026-12.json.gz' → { tier, key: '2026-12' } ไม่ใช่ไฟล์สำรอง คืน null
export function parseBackupPath(path) {
  const match = /^(daily|weekly|monthly)\/(\d{4}-\d{2}(?:-\d{2})?)\.json\.gz$/.exec(path ?? '')
  if (!match) return null
  return { tier: match[1], key: match[2] }
}

// ชื่อที่แสดง: รายเดือน 'ธันวาคม 2569' อื่น ๆ '8 ธ.ค. 2569'
export function backupFileLabel(path) {
  const parsed = parseBackupPath(path)
  if (!parsed) return path
  if (parsed.tier === 'monthly') {
    const [year, month] = parsed.key.split('-').map(Number)
    return `${THAI_MONTH_NAMES[month - 1]} ${year + 543}`
  }
  return formatThaiDate(parsed.key)
}

// ชื่อไฟล์ตอนดาวน์โหลด เช่น ttv-backup-monthly-2026-12.json.gz
export function downloadFileName(path) {
  const parsed = parseBackupPath(path)
  return parsed ? `ttv-backup-${parsed.tier}-${parsed.key}.json.gz` : 'ttv-backup.json.gz'
}

// รายการไฟล์จาก storage → เรียง รายเดือน > รายสัปดาห์ > รายวัน ใหม่สุดก่อน
export function sortBackupFiles(files) {
  const rank = (tier) => BACKUP_TIERS.indexOf(tier)
  return [...files].sort((a, b) => rank(a.tier) - rank(b.tier) || b.path.localeCompare(a.path))
}

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
