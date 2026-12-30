// Edge Function: ส่งข้อมูลให้ Google Apps Script ทำสำเนาไว้ใน Google Drive (ดู supabase/migration_offsite_drive.sql)
// deploy แบบ verify_jwt = false เพราะตรวจ token ใน header x-offsite-token กับค่าใน Vault เอง
// action:
//   manifest → ไฟล์สำรองทุกชั้นพร้อมลิงก์ดาวน์โหลด, รายการรูปสินค้า (ไม่มีลิงก์), รายชื่อผู้ใช้
//   sign     → ลิงก์ดาวน์โหลดรูปสินค้า ครั้งละไม่เกิน 100 ไฟล์
//   report   → บันทึกผลลง offsite_log
import { createClient } from 'npm:@supabase/supabase-js@2'

// prefix นำหน้าชื่อชั้น: ราคาทุนไปอยู่โฟลเดอร์ database/cost-daily ฯลฯ ใน Drive แยกจากไฟล์หลัก
const BACKUP_SETS = [
  { bucket: 'backups', prefix: '' },
  { bucket: 'cost-backups', prefix: 'cost-' },
]
const IMAGE_BUCKET = 'product-images'
const TIERS = ['daily', 'weekly', 'monthly']
const URL_TTL = 900 // วินาที
const MAX_SIGN = 100
const STATUSES = ['ok', 'partial', 'error']

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const count = (value: unknown) => (Number.isInteger(value) && (value as number) >= 0 ? (value as number) : 0)

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'ใช้ POST เท่านั้น' })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: tokenOk, error: tokenError } = await db.rpc('offsite_token_valid', {
    p_token: req.headers.get('x-offsite-token') ?? '',
  })
  if (tokenError) return reply(500, { error: 'ตรวจ token ไม่สำเร็จ' })
  if (tokenOk !== true) return reply(401, { error: 'ไม่มีสิทธิ์' })

  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'body ต้องเป็น JSON' })
  }

  try {
    if (body.action === 'manifest') {
      const backups = []
      for (const { bucket, prefix } of BACKUP_SETS) {
        for (const tier of TIERS) {
          const { data, error } = await db.storage.from(bucket).list(tier, { limit: 1000 })
          if (error) throw new Error(`อ่านรายการไฟล์สำรอง ${prefix}${tier} ไม่สำเร็จ: ${error.message}`)
          const paths = (data ?? []).map((f) => `${tier}/${f.name}`).filter((p) => p.endsWith('.json.gz'))
          if (paths.length === 0) continue
          const { data: signed, error: signError } = await db.storage.from(bucket).createSignedUrls(paths, URL_TTL)
          if (signError) throw new Error(`สร้างลิงก์ไฟล์สำรองไม่สำเร็จ: ${signError.message}`)
          for (const item of signed ?? []) {
            if (item.signedUrl) backups.push({ path: `${prefix}${item.path}`, url: item.signedUrl })
          }
        }
      }

      const { data: images, error: imageError } = await db.rpc('offsite_image_list')
      if (imageError) throw new Error(`อ่านรายการรูปไม่สำเร็จ: ${imageError.message}`)

      // รายชื่อผู้ใช้ (ไม่มีรหัสผ่าน) ใช้สร้างบัญชีใหม่ให้ id ตรงกับ profiles เมื่อกู้คืนบนโปรเจกต์ใหม่
      const users = []
      for (let page = 1; ; page++) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
        if (error) throw new Error(`อ่านรายชื่อผู้ใช้ไม่สำเร็จ: ${error.message}`)
        for (const u of data.users) {
          users.push({ id: u.id, email: u.email, created_at: u.created_at, user_metadata: u.user_metadata ?? {} })
        }
        if (data.users.length < 1000) break
      }

      return reply(200, { generated_at: new Date().toISOString(), backups, images: images ?? [], users })
    }

    if (body.action === 'sign') {
      const paths = Array.isArray(body.paths) ? body.paths.filter((p) => typeof p === 'string') : []
      if (paths.length === 0 || paths.length > MAX_SIGN) return reply(400, { error: `ส่ง paths 1-${MAX_SIGN} รายการ` })
      const { data, error } = await db.storage.from(IMAGE_BUCKET).createSignedUrls(paths as string[], URL_TTL)
      if (error) throw new Error(`สร้างลิงก์รูปไม่สำเร็จ: ${error.message}`)
      return reply(200, { urls: (data ?? []).filter((i) => i.signedUrl).map((i) => ({ path: i.path, url: i.signedUrl })) })
    }

    if (body.action === 'report') {
      const status = STATUSES.includes(body.status as string) ? (body.status as string) : 'error'
      const { error } = await db.from('offsite_log').insert({
        status,
        backups_copied: count(body.backups_copied),
        images_copied: count(body.images_copied),
        images_remaining: count(body.images_remaining),
        error: typeof body.error === 'string' ? body.error.slice(0, 2000) : null,
      })
      if (error) throw new Error(`บันทึกผลไม่สำเร็จ: ${error.message}`)
      return reply(200, { status: 'ok' })
    }

    return reply(400, { error: 'action ต้องเป็น manifest, sign หรือ report' })
  } catch (thrown) {
    return reply(500, { error: thrown instanceof Error ? thrown.message : String(thrown) })
  }
})
