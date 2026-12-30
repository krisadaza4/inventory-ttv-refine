// ขั้นตอนสำรองข้อมูล 1 รอบ ใช้ทั้งใน Edge Function (Deno) และเทสต์ (Vitest) db = supabase client แบบ service role
import { BACKUP_FORMAT, BACKUP_VERSION, KEEP, SETS, backupTargets, namesToPrune, verifyBackup } from './plan.js'

const PAGE = 1000

async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function gunzip(blob) {
  return await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

const messageOf = (thrown) => (thrown instanceof Error ? thrown.message : String(thrown))

// สำรอง 1 ชุด (SETS ใน plan.js) จดความคืบหน้าลง done เพื่อให้รู้ว่าเขียนไฟล์ไหนไปแล้วแม้พลาดกลางทาง
async function backupSet(db, set, now, done) {
  const bucket = db.storage.from(set.bucket)
  const listNames = async (tier) => {
    const { data, error } = await bucket.list(tier, { limit: 1000 })
    if (error) throw new Error(`อ่านรายการไฟล์ ${tier} ไม่สำเร็จ: ${error.message}`)
    return (data ?? []).map((f) => f.name).filter((name) => name.endsWith('.json.gz'))
  }

  // 1) ดึงข้อมูลทุกตาราง ทีละ 1000 แถว เรียงตาม primary key
  const tables = {}
  const counts = {}
  for (const table of set.tables) {
    const rows = []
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

  const file = await gzip(
    JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, created_at: now.toISOString(), row_counts: counts, tables }),
  )

  // 2) เขียนไฟล์ทุกชั้นที่ถึงรอบ
  const targets = backupTargets(now, { weekly: await listNames('weekly'), monthly: await listNames('monthly') })
  for (const target of targets) {
    const { error } = await bucket.upload(target.path, new Blob([file], { type: 'application/gzip' }), {
      contentType: 'application/gzip',
      upsert: true,
    })
    if (error) throw new Error(`อัปโหลด ${target.path} ไม่สำเร็จ: ${error.message}`)
    done.tiers.add(target.tier)
    done.paths.push(set.prefix + target.path)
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

  done.size += file.byteLength
  Object.assign(done.counts, counts)
}

// สำรองทุกชุดแล้วจดผลลง backup_log 1 แถว ชุดหนึ่งพลาดไม่ทำให้อีกชุดไม่ได้สำรอง แต่ผลรวมนับเป็นไม่สำเร็จ
export async function runBackup(db, trigger, now = new Date()) {
  const done = { tiers: new Set(), paths: [], size: 0, counts: {} }
  const errors = []
  for (const set of SETS) {
    try {
      await backupSet(db, set, now, done)
    } catch (thrown) {
      errors.push(`${set.label}: ${messageOf(thrown)}`)
    }
  }
  const ok = errors.length === 0
  const row = {
    trigger,
    status: ok ? 'ok' : 'error',
    tiers: [...done.tiers],
    paths: done.paths,
    size_bytes: done.size,
    row_counts: done.counts,
    verified: ok,
    error: ok ? null : errors.join(' / '),
  }
  await db.from('backup_log').insert(row)
  return row
}
