// Edge Function: สำรองข้อมูลอัตโนมัติ (เรียกโดย pg_cron ทุกวัน 18:00 เวลาไทย ดู supabase/migration_auto_backup.sql)
// deploy แบบ verify_jwt = false เพราะตรวจ token ใน header x-backup-token กับค่าใน Vault เอง
import { createClient } from 'npm:@supabase/supabase-js@2'
import { runBackup } from './run.js'

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'ใช้ POST เท่านั้น' })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: tokenOk, error: tokenError } = await db.rpc('backup_token_valid', {
    p_token: req.headers.get('x-backup-token') ?? '',
  })
  if (tokenError) return reply(500, { error: 'ตรวจ token ไม่สำเร็จ' })
  if (tokenOk !== true) return reply(401, { error: 'ไม่มีสิทธิ์' })

  let trigger = 'cron'
  try {
    const body = await req.json()
    if (body?.trigger === 'manual') trigger = 'manual'
  } catch {
    // ไม่มี body ถือว่าเป็นรอบตั้งเวลา
  }

  const result = await runBackup(db, trigger)
  return reply(result.status === 'ok' ? 200 : 500, result)
})
