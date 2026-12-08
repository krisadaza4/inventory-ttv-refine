// เตือนให้เก็บสำเนาไว้นอกระบบเดือนละครั้ง (ระบบสำรองใน Supabase ให้ทุกวันอยู่แล้ว)
// จำวันที่ดาวน์โหลดไฟล์สำรองล่าสุดในเบราว์เซอร์ (แยกแต่ละเครื่อง) นับทั้งไฟล์สำรองอัตโนมัติและ Excel
export const BACKUP_KEY = 'inventory-ttv:last-backup'
export const REMIND_AFTER_DAYS = 30

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

// วันที่สำรองล่าสุด 'YYYY-MM-DD' ไม่มี/อ่านไม่ได้ คืน null
export function readLastBackup(storage = globalThis.localStorage) {
  try {
    const saved = storage.getItem(BACKUP_KEY)
    return ISO_DATE.test(saved ?? '') ? saved : null
  } catch {
    return null
  }
}

// บันทึกไม่ได้ก็ไม่เป็นไร แค่จะเตือนอีกครั้ง
export function saveLastBackup(date, storage = globalThis.localStorage) {
  try {
    storage.setItem(BACKUP_KEY, date)
  } catch {
    // ไม่จำค่า
  }
}

// จำนวนวันจาก last ถึง today (ทั้งคู่ 'YYYY-MM-DD') last เป็น null คืน null
export function daysSince(last, today) {
  if (!last) return null
  const toDay = (iso) => {
    const [y, m, d] = iso.split('-').map(Number)
    return Date.UTC(y, m - 1, d) / 86400000
  }
  return Math.round(toDay(today) - toDay(last))
}

// ข้อความเตือน หรือ null ถ้ายังไม่ถึงเวลา
export function backupReminder(last, today) {
  const days = daysSince(last, today)
  const how = 'กด "ไฟล์สำรองอัตโนมัติ" แล้วดาวน์โหลดไฟล์รายเดือน เก็บไว้ในคอมหรือ Google Drive'
  if (days === null) return `เครื่องนี้ยังไม่เคยเก็บสำเนาข้อมูลไว้นอกระบบ ${how}`
  if (days < REMIND_AFTER_DAYS) return null
  return `เก็บสำเนาข้อมูลไว้นอกระบบครั้งล่าสุด ${days} วันที่แล้ว ${how}`
}
