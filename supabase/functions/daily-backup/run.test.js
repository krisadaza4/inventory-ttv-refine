import { describe, expect, it } from 'vitest'
import { COST_TABLES, TABLES } from './plan.js'
import { gunzip, runBackup } from './run.js'

// supabase client จำลอง: ตารางและ bucket อยู่ในหน่วยความจำ
function fakeDb({ rows = {}, files = {}, failTable, failUploadBucket } = {}) {
  const buckets = { backups: new Map(), 'cost-backups': new Map() }
  for (const [bucket, names] of Object.entries(files)) for (const name of names) buckets[bucket].set(name, new Blob(['x']))
  const log = []
  return {
    buckets,
    log,
    from: (name) => ({
      insert: async (row) => {
        log.push(row)
        return { error: null }
      },
      select() {
        return this
      },
      order() {
        return this
      },
      range: async (from, to) =>
        name === failTable ? { data: null, error: { message: 'พัง' } } : { data: (rows[name] ?? []).slice(from, to + 1), error: null },
    }),
    storage: {
      from: (bucket) => ({
        list: async (tier) => ({
          data: [...buckets[bucket].keys()].filter((p) => p.startsWith(`${tier}/`)).map((p) => ({ name: p.slice(tier.length + 1) })),
          error: null,
        }),
        upload: async (path, blob) => {
          if (bucket === failUploadBucket) return { error: { message: 'เต็ม' } }
          buckets[bucket].set(path, blob)
          return { error: null }
        },
        download: async (path) => ({ data: buckets[bucket].get(path), error: null }),
        remove: async (paths) => {
          paths.forEach((p) => buckets[bucket].delete(p))
          return { error: null }
        },
      }),
    },
  }
}

const NOW = new Date('2026-12-30T11:00:00Z')
const read = async (db, bucket, path) => JSON.parse(await gunzip(db.buckets[bucket].get(path)))

describe('runBackup', () => {
  const rows = { products: Array.from({ length: 1001 }, (_, id) => ({ id })), product_cost_lots: [{ id: 'l1', unit_cost: 9 }] }

  it('ราคาทุนอยู่คนละ bucket กับไฟล์หลักที่ Store/QC เปิดได้', async () => {
    const db = fakeDb({ rows })
    const result = await runBackup(db, 'manual', NOW)
    expect(result).toMatchObject({ status: 'ok', verified: true, error: null })
    const main = await read(db, 'backups', 'daily/2026-12-30.json.gz')
    expect(main.tables.products).toHaveLength(1001)
    expect(Object.keys(main.tables)).toEqual(TABLES.map((t) => t.name))
    expect(JSON.stringify(main)).not.toMatch('cost')
    const costs = await read(db, 'cost-backups', 'daily/2026-12-30.json.gz')
    expect(Object.keys(costs.tables)).toEqual(COST_TABLES.map((t) => t.name))
    expect(costs.tables.product_cost_lots).toEqual(rows.product_cost_lots)
    expect(result.paths).toContain('cost-daily/2026-12-30.json.gz')
    expect(db.log).toHaveLength(1)
  })

  it('ชุดราคาทุนพลาด ไฟล์หลักยังสำรองครบ แต่แจ้งว่าไม่สำเร็จ', async () => {
    const db = fakeDb({ rows, failUploadBucket: 'cost-backups' })
    const result = await runBackup(db, 'cron', NOW)
    expect(result.status).toBe('error')
    expect(result.error).toMatch('ราคาทุน')
    expect(db.buckets.backups.has('daily/2026-12-30.json.gz')).toBe(true)
  })

  it('ชุดหลักพลาด ราคาทุนยังสำรอง', async () => {
    const db = fakeDb({ rows, failTable: 'products' })
    const result = await runBackup(db, 'cron', NOW)
    expect(result).toMatchObject({ status: 'error', verified: false })
    expect(result.paths.every((p) => p.startsWith('cost-'))).toBe(true)
    expect(db.buckets['cost-backups'].has('daily/2026-12-30.json.gz')).toBe(true)
  })

  it('ลบไฟล์เก่าเกินกำหนดเฉพาะใน bucket ของตัวเอง', async () => {
    const old = Array.from({ length: 14 }, (_, i) => `daily/2026-12-${String(i + 10)}.json.gz`)
    const db = fakeDb({ rows, files: { 'cost-backups': old } })
    await runBackup(db, 'cron', NOW)
    expect(db.buckets['cost-backups'].has('daily/2026-12-10.json.gz')).toBe(false)
    expect([...db.buckets['cost-backups'].keys()].filter((p) => p.startsWith('daily/'))).toHaveLength(14)
  })
})
