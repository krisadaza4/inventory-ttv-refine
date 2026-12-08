// Edge Function: สำรองข้อมูลอัตโนมัติ (เรียกโดย pg_cron ทุกวัน 18:00 เวลาไทย ดู supabase/migration_auto_backup.sql)
// deploy แบบ verify_jwt = false เพราะตรวจ token ใน header x-backup-token กับค่าใน Vault เอง
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BUCKET,
  KEEP,
  TABLES,
  backupTargets,
  namesToPrune,
  verifyBackup,
} from './plan.js'

const PAGE = 1000

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function gunzip(blob: Blob): Promise<string> {
  return await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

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

  const bucket = db.storage.from(BUCKET)
  const listNames = async (tier: string) => {
    const { data, error } = await bucket.list(tier, { limit: 1000 })
    if (error) throw new Error(`อ่านรายการไฟล์ ${tier} ไม่สำเร็จ: ${error.message}`)
    return (data ?? []).map((f) => f.name).filter((name) => name.endsWith('.json.gz'))
  }

  let paths: string[] = []
  let tiers: string[] = []
  try {
    // 1) ดึงข้อมูลทุกตาราง ทีละ 1000 แถว เรียงตาม primary key
    const tables: Record<string, unknown[]> = {}
    const counts: Record<string, number> = {}
    for (const table of TABLES) {
      const rows: unknown[] = []
      for (let from = 0; ; from += PAGE) {
        let query = db.from(table.name).select('*')
        for (const column of table.order) query = query.order(column, { ascending: true })
        const { data, error } = await query.range(from, from + PAGE - 1)
        if (error) throw new Error(`ดึงตาราง ${table.name} ไม่สำเร็จ: ${error.message}`)
        rows.push(...(data ?? []))
        if (!data || data.length < PAGE) break
      }
      tables[table.name] = rows
      counts[table.name] = rows.length
    }

    const createdAt = new Date()
    const file = await gzip(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        created_at: createdAt.toISOString(),
        row_counts: counts,
        tables,
      }),
    )

    // 2) เขียนไฟล์ทุกชั้นที่ถึงรอบ
    const existing = { weekly: await listNames('weekly'), monthly: await listNames('monthly') }
    const targets = backupTargets(createdAt, existing)
    tiers = targets.map((t) => t.tier)
    for (const target of targets) {
      const { error } = await bucket.upload(target.path, new Blob([file], { type: 'application/gzip' }), {
        contentType: 'application/gzip',
        upsert: true,
      })
      if (error) throw new Error(`อัปโหลด ${target.path} ไม่สำเร็จ: ${error.message}`)
      paths.push(target.path)
    }

    // 3) อ่านไฟล์รายวันกลับมาตรวจว่าเปิดได้และจำนวนแถวครบ
    const { data: saved, error: downloadError } = await bucket.download(targets[0].path)
    if (downloadError || !saved) throw new Error(`อ่านไฟล์ที่เพิ่งสำรองไม่สำเร็จ: ${downloadError?.message}`)
    const problem = verifyBackup(JSON.parse(await gunzip(saved)), counts)
    if (problem) throw new Error(`ตรวจไฟล์ไม่ผ่าน: ${problem}`)

    // 4) ลบไฟล์เก่าเกินจำนวนที่เก็บ
    for (const [tier, keep] of Object.entries(KEEP)) {
      const old = namesToPrune(await listNames(tier), keep).map((name) => `${tier}/${name}`)
      if (old.length > 0) {
        const { error } = await bucket.remove(old)
        if (error) throw new Error(`ลบไฟล์เก่าใน ${tier} ไม่สำเร็จ: ${error.message}`)
      }
    }

    await db.from('backup_log').insert({
      trigger,
      status: 'ok',
      tiers,
      paths,
      size_bytes: file.byteLength,
      row_counts: counts,
      verified: true,
    })
    return reply(200, { status: 'ok', paths, size_bytes: file.byteLength, row_counts: counts })
  } catch (thrown) {
    const message = thrown instanceof Error ? thrown.message : String(thrown)
    await db.from('backup_log').insert({ trigger, status: 'error', tiers, paths, error: message })
    return reply(500, { status: 'error', error: message })
  }
})
