import {
  FLOOR_FEATURE_COLUMNS,
  MONTHLY_SALES_COLUMNS,
  MOVEMENT_COLUMNS,
  PLACEMENT_COLUMNS,
  PRODUCT_COLUMNS,
  PROFILE_COLUMNS,
  RACK_CELL_COLUMNS,
  RACK_ZONE_COLUMNS,
  toFloorFeature,
  toMonthlySale,
  toMonthlySaleRow,
  toMovement,
  toPlacement,
  toPlacementRow,
  toMovementStat,
  toProduct,
  toProductRow,
  toProfile,
  toRackCell,
  toRackCellRow,
  toRackZone,
  toRackZoneRow,
} from './mappers.js'
import {
  BACKUP_BUCKET,
  BACKUP_LOG_COLUMNS,
  BACKUP_TIERS,
  COST_BACKUP_BUCKET,
  DOWNLOAD_URL_TTL,
  OFFSITE_LOG_COLUMNS,
  costBackupPath,
  downloadFileName,
  parseBackupPath,
  sortBackupFiles,
  storageLocation,
  toBackupLog,
  toOffsiteLog,
} from './autoBackup.js'
import { LOT_COLUMNS, LOT_HISTORY_COLUMNS, toCostLot, toLotHistory, toLotInsertRow, toLotUpdateRow } from './costs.js'
import { isPlainCell } from './shelf.js'
import { groupIdsByValue } from './bulkEdit.js'
import { IMAGE_BUCKET, IMAGE_URL_TTL, LOGO_PATH, imagePathFor } from './productImages.js'
import { REPAIR_FILTER, REPAIR_TYPES } from './stockRules.js'
import { ERROR_MESSAGE, toThaiError } from './supabaseErrors.js'
import { invokeManageUsers } from './userAdmin.js'
import { isBanned } from '../../supabase/functions/manage-users/rules.js'

export const PAGE_SIZE = 50
// ส่งออก Excel: ดึงทีละ 1000 แถว (ค่าสูงสุดต่อครั้งของ Supabase) กันไฟล์ใหญ่เกินด้วย EXPORT_MAX_ROWS
export const EXPORT_PAGE_SIZE = 1000
export const EXPORT_MAX_ROWS = 50000
// นำเข้าสินค้าจาก Excel: บันทึกทีละชุด ไม่ส่งทีละรายการ
export const IMPORT_BATCH_SIZE = 500

// รันคำสั่ง Supabase แล้วคืน { data, error } เสมอ error เป็นข้อความไทย ไม่โยนต่อ
async function run(buildQuery) {
  try {
    const { data, error } = await buildQuery()
    return { data, error: toThaiError(error) }
  } catch (thrown) {
    return { data: null, error: toThaiError(thrown) }
  }
}

// ดึงทุกแถวทีละ EXPORT_PAGE_SIZE (Supabase คืนได้สูงสุด 1000 แถวต่อครั้ง) คืน { rows, error }
async function fetchAll(buildPage) {
  const rows = []
  for (let from = 0; from < EXPORT_MAX_ROWS; from += EXPORT_PAGE_SIZE) {
    const { data, error } = await run(() => buildPage(from, from + EXPORT_PAGE_SIZE - 1))
    if (error) return { rows: [], error }
    rows.push(...(data ?? []))
    if ((data ?? []).length < EXPORT_PAGE_SIZE) break
  }
  return { rows, error: null }
}

// แก้หลายรายการ: ส่ง id ทีละ UPDATE_BATCH_SIZE (id อยู่ใน URL ห้ามยาวเกิน)
export const UPDATE_BATCH_SIZE = 100

// update แถวตาม id แล้วนับแถวที่บันทึกได้จริง RLS กรองแถวออกเงียบ ๆ จึงถือว่าไม่ครบ = ไม่มีสิทธิ์
async function updateByIds(client, ids, row) {
  let updated = 0
  for (let i = 0; i < ids.length; i += UPDATE_BATCH_SIZE) {
    const batch = ids.slice(i, i + UPDATE_BATCH_SIZE)
    const { data, error } = await run(() => client.from('products').update(row).in('id', batch).select('id'))
    if (error) return { updated, error }
    updated += data.length
    if (data.length < batch.length) return { updated, error: ERROR_MESSAGE.NOT_FOUND }
  }
  return { updated, error: null }
}

// ตัวกรองประเภทในหน้าประวัติ: REPAIR_FILTER = ส่งซ่อม/ซ่อมเสร็จ/ตัดจำหน่าย รวมกัน
const filterType = (query, type) => {
  if (!type) return query
  return type === REPAIR_FILTER ? query.in('type', REPAIR_TYPES) : query.eq('type', type)
}

// ตัวกรองประวัติร่วมกันของหน้าจอและส่งออก: สินค้า ประเภท ช่วงวันที่
function filterMovements(query, { productId, type, dateFrom, dateTo }) {
  let q = query
  if (productId) q = q.eq('product_id', productId)
  q = filterType(q, type)
  if (dateFrom) q = q.gte('movement_date', dateFrom)
  if (dateTo) q = q.lte('movement_date', dateTo)
  return q
}

// เติม balance = คงเหลือ (ของดี) หลังรายการนั้น คำนวณในฐานข้อมูล จึงถูกแม้หน้าจอกรองอยู่
// คำนวณไม่สำเร็จไม่ถือว่าโหลดประวัติพลาด: balance เป็น null
async function withBalances(client, movements) {
  if (movements.length === 0) return movements
  const { data, error } = await run(() => client.rpc('movement_balances', { p_ids: movements.map((m) => m.id) }))
  const byId = new Map(error ? [] : (data ?? []).map((r) => [r.id, Number(r.balance)]))
  return movements.map((m) => ({ ...m, balance: byId.get(m.id) ?? null }))
}

// ตั้งใจไม่มีฟังก์ชันลบข้อมูลหลัก (ผังชั้นวางเป็นข้อมูลตำแหน่ง ลบได้) และบันทึกรายการเคลื่อนไหวผ่าน record_movement เท่านั้น
export function createRepository(client) {
  return {
    // ดึงทีละ EXPORT_PAGE_SIZE เพราะ Supabase คืนได้สูงสุด 1000 แถวต่อครั้ง (เรียงด้วย id ด้วยให้แบ่งหน้าได้แน่นอน)
    async listProducts({ includeInactive = false } = {}) {
      const all = []
      for (let from = 0; from < EXPORT_MAX_ROWS; from += EXPORT_PAGE_SIZE) {
        const { data, error } = await run(() => {
          let query = client.from('product_stock').select(PRODUCT_COLUMNS)
          if (!includeInactive) query = query.eq('active', true)
          return query
            .order('name', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + EXPORT_PAGE_SIZE - 1)
        })
        if (error) return { products: [], error }
        all.push(...data.map(toProduct))
        if (data.length < EXPORT_PAGE_SIZE) break
      }
      return { products: all, error: null }
    },

    // ไม่มี id = เพิ่มใหม่, มี id = แก้ไข คืน id ของสินค้า (หน้าจอโหลดรายการใหม่เพื่อได้คงเหลือ)
    async saveProduct(product) {
      const row = toProductRow(product)
      const { data, error } = await run(() => {
        const table = client.from('products')
        const query = product.id ? table.update(row).eq('id', product.id) : table.insert(row)
        return query.select('id').single()
      })
      return { id: error ? null : data.id, error }
    },

    // เพิ่มสินค้าหลายรายการ (นำเข้าจาก Excel) ชุดไหนผิดพลาดหยุดทันที ชุดก่อนหน้าบันทึกไปแล้ว
    // นำเข้าซ้ำได้: หน้าจอกรองรหัสที่มีอยู่แล้วออกก่อนเสมอ
    async insertProducts(products) {
      let inserted = 0
      for (let i = 0; i < products.length; i += IMPORT_BATCH_SIZE) {
        const batch = products.slice(i, i + IMPORT_BATCH_SIZE)
        const { error } = await run(() => client.from('products').insert(batch.map(toProductRow)))
        if (error) return { inserted, error }
        inserted += batch.length
      }
      return { inserted, error: null }
    },

    // รูปสินค้า (admin): อัปโหลดไฟล์ใหม่ → บันทึก image_path → ลบรูปเก่า
    // บันทึก image_path ไม่สำเร็จ ลบไฟล์ที่เพิ่งอัปโหลด ไม่ให้มีไฟล์ค้างใน bucket
    async uploadProductImage(product, blob) {
      const bucket = client.storage.from(IMAGE_BUCKET)
      const path = imagePathFor(product.id)
      const uploaded = await run(() => bucket.upload(path, blob, { contentType: 'image/jpeg', upsert: false }))
      if (uploaded.error) return { imagePath: null, error: uploaded.error }

      const { error } = await run(() =>
        client.from('products').update({ image_path: path }).eq('id', product.id).select('id').single(),
      )
      if (error) {
        await run(() => bucket.remove([path]))
        return { imagePath: null, error }
      }
      if (product.imagePath) await run(() => bucket.remove([product.imagePath]))
      return { imagePath: path, error: null }
    },

    async removeProductImage(product) {
      const { error } = await run(() =>
        client.from('products').update({ image_path: null }).eq('id', product.id).select('id').single(),
      )
      if (error) return { error }
      if (product.imagePath) await run(() => client.storage.from(IMAGE_BUCKET).remove([product.imagePath]))
      return { error: null }
    },

    // bucket เป็นแบบส่วนตัว: ขอลิงก์ชั่วคราวทีเดียวหลายรูป คืน { [path]: url } รูปที่ขอไม่ได้จะไม่มีในผล
    async signImageUrls(paths) {
      const urls = {}
      for (let i = 0; i < paths.length; i += IMPORT_BATCH_SIZE) {
        const batch = paths.slice(i, i + IMPORT_BATCH_SIZE)
        const { data, error } = await run(() => client.storage.from(IMAGE_BUCKET).createSignedUrls(batch, IMAGE_URL_TTL))
        if (error) return { urls, error }
        for (const item of data) if (item.signedUrl && !item.error) urls[item.path] = item.signedUrl
      }
      return { urls, error: null }
    },

    // โลโก้ร้าน: ยังไม่เคยตั้ง (ไม่มีไฟล์) คืน url = null
    async getLogoUrl() {
      const { data, error } = await run(() => client.storage.from(IMAGE_BUCKET).createSignedUrl(LOGO_PATH, IMAGE_URL_TTL))
      return { url: error ? null : (data?.signedUrl ?? null) }
    },

    // เขียนทับไฟล์เดิม cache สั้น เพื่อให้เห็นโลโก้ใหม่เร็ว
    async uploadLogo(blob) {
      const { error } = await run(() =>
        client.storage
          .from(IMAGE_BUCKET)
          .upload(LOGO_PATH, blob, { contentType: 'image/jpeg', upsert: true, cacheControl: '60' }),
      )
      return { error }
    },

    // ตั้งหมวดหมู่ให้หลายรายการ คืนจำนวนที่บันทึกได้ (ชุดไหนผิดพลาดหยุดทันที)
    async setProductsCategory(ids, category) {
      return updateByIds(client, ids, { category: String(category ?? '').trim() })
    },

    // ตั้งจุดสั่งซื้อหลายรายการ changes = [{ id, reorderPoint }] บันทึกครั้งเดียวต่อค่า
    async setReorderPoints(changes) {
      let updated = 0
      for (const { value, ids } of groupIdsByValue(changes.map((c) => ({ id: c.id, value: c.reorderPoint })))) {
        const result = await updateByIds(client, ids, { reorder_point: value })
        updated += result.updated
        if (result.error) return { updated, error: result.error }
      }
      return { updated, error: null }
    },

    // เปิด/ปิดใช้งานหลายรายการ คืนจำนวนที่บันทึกได้ (ชุดไหนผิดพลาดหยุดทันที)
    async setProductsActive(ids, active) {
      return updateByIds(client, ids, { active })
    },

    // ลบสินค้าที่ปิดใช้งานแล้วพร้อมประวัติ (delete_products ตรวจซ้ำ) แล้วลบไฟล์รูป คืนจำนวนที่ลบ
    async deleteProducts(ids) {
      const { data, error } = await run(() => client.rpc('delete_products', { p_ids: ids }))
      if (error) return { deleted: 0, error }
      const paths = (data ?? []).map((row) => row.image_path).filter(Boolean)
      if (paths.length > 0) await run(() => client.storage.from(IMAGE_BUCKET).remove(paths))
      return { deleted: (data ?? []).length, error: null }
    },

    async setProductActive(id, active) {
      const { error } = await run(() =>
        client.from('products').update({ active }).eq('id', id).select('id').single(),
      )
      return { error }
    },

    async recordMovement(movement) {
      const note = String(movement.note ?? '').trim()
      const { data, error } = await run(() =>
        client.rpc('record_movement', {
          p_product_id: movement.productId,
          p_type: movement.type,
          p_quantity: Number(movement.quantity),
          p_movement_date: movement.movementDate,
          p_note: note || null,
          // คลังย่อยเลิกใช้แล้ว: ส่ง null เสมอ (record_movement ยังรับพารามิเตอร์นี้)
          p_warehouse_id: null,
        }),
      )
      return { movement: error ? null : toMovement(data), error }
    },

    // บันทึกหลายรายการทั้งใบ (record_movements): รายการไหนไม่ผ่าน ฐานข้อมูลย้อนกลับทั้งใบ ไม่เหลือรายการที่บันทึกไปครึ่งเดียว
    // items = [{ productId, type, quantity, note }] คืน { saved: จำนวนที่บันทึก, error }
    async recordMovements({ items, movementDate }) {
      const payload = items.map((item) => ({
        product_id: item.productId,
        type: item.type,
        quantity: Number(item.quantity),
        note: String(item.note ?? '').trim() || null,
      }))
      const { data, error } = await run(() =>
        client.rpc('record_movements', { p_items: payload, p_movement_date: movementDate || null }),
      )
      return { saved: error ? 0 : Number(data), error }
    },

    // คำสั่งซื้อออนไลน์ที่เคยเบิกแล้ว ตามเลขคำสั่งซื้อที่อ่านจาก PDF คืน { rows: [{ platform, orderNo, sku }], error }
    async listIssuedOrders(orderNos) {
      const unique = [...new Set(orderNos)]
      const rows = []
      for (let i = 0; i < unique.length; i += UPDATE_BATCH_SIZE) {
        const batch = unique.slice(i, i + UPDATE_BATCH_SIZE)
        const { data, error } = await run(() =>
          client.from('online_issued_orders').select('platform, order_no, sku').in('order_no', batch),
        )
        if (error) return { rows: [], error }
        rows.push(...(data ?? []).map((r) => ({ platform: r.platform, orderNo: r.order_no, sku: r.sku })))
      }
      return { rows, error: null }
    },

    // เบิกออกจาก PDF: บันทึกคำสั่งซื้อ + เบิกออกทั้งใบใน transaction เดียว (record_online_issue)
    async recordOnlineIssue({ items, orders, movementDate }) {
      const payload = items.map((item) => ({
        product_id: item.productId,
        type: item.type,
        quantity: Number(item.quantity),
        note: String(item.note ?? '').trim() || null,
      }))
      const { data, error } = await run(() =>
        client.rpc('record_online_issue', { p_items: payload, p_orders: orders, p_movement_date: movementDate || null }),
      )
      return { saved: error ? 0 : Number(data), error }
    },

    // เบิกออกจาก CSV ของ Express: รายการ (เลขใบกำกับ + รหัส Express) ที่เคยเบิกแล้ว คืน { rows: [{ invoiceNo, code }], error }
    async listExpressIssued(invoiceNos) {
      const unique = [...new Set(invoiceNos)]
      const rows = []
      for (let i = 0; i < unique.length; i += UPDATE_BATCH_SIZE) {
        const batch = unique.slice(i, i + UPDATE_BATCH_SIZE)
        const { data, error } = await run(() =>
          client.from('express_issued_lines').select('invoice_no, express_code').in('invoice_no', batch),
        )
        if (error) return { rows: [], error }
        rows.push(...(data ?? []).map((r) => ({ invoiceNo: r.invoice_no, code: r.express_code })))
      }
      return { rows, error: null }
    },

    // รหัส Express ที่จำไว้ว่าตรงกับสินค้าไหน คืน { mappings: Map(code → productId | null), error }
    async listExpressMappings() {
      const { data, error } = await run(() => client.from('express_sku_map').select('express_code, product_id'))
      if (error) return { mappings: new Map(), error }
      return { mappings: new Map((data ?? []).map((r) => [r.express_code, r.product_id ?? null])), error: null }
    },

    // เบิกออกจาก CSV ของ Express: จำรหัส + บันทึกใบกำกับ + เบิกออกทุกรายการใน transaction เดียว (record_express_issue)
    // items = [{ productId, quantity, note, movementDate }] lines = [{ invoice_no, express_code, movement_date, customer }]
    async recordExpressIssue({ items, lines, mappings = [] }) {
      const payload = items.map((item) => ({
        product_id: item.productId,
        quantity: Number(item.quantity),
        note: String(item.note ?? '').trim() || null,
        movement_date: item.movementDate,
      }))
      const { data, error } = await run(() =>
        client.rpc('record_express_issue', { p_items: payload, p_lines: lines, p_mappings: mappings }),
      )
      return { saved: error ? 0 : Number(data), error }
    },

    // ชุดสินค้า (Bundle) ทั้งหมดพร้อมชิ้นส่วน คืน { bundles: [{ sku, updatedAt, items: [{ productId, quantity }] }], error }
    async listBundles() {
      const { data, error } = await run(() =>
        client.from('product_bundles').select('sku, updated_at, product_bundle_items(product_id, quantity)').order('sku', { ascending: true }),
      )
      if (error) return { bundles: [], error }
      const bundles = (data ?? []).map((b) => ({
        sku: b.sku,
        updatedAt: b.updated_at,
        items: (b.product_bundle_items ?? []).map((i) => ({ productId: i.product_id, quantity: Number(i.quantity) })),
      }))
      return { bundles, error: null }
    },

    // บันทึกชุด (เพิ่มใหม่ oldSku = null หรือแก้ไข/เปลี่ยนรหัส) แทนที่ชิ้นส่วนทั้งหมด
    async saveBundle({ sku, items, oldSku = null }) {
      const { error } = await run(() =>
        client.rpc('save_product_bundle', {
          p_sku: sku,
          p_items: items.map((i) => ({ product_id: i.productId, quantity: Number(i.quantity) })),
          p_old_sku: oldSku,
        }),
      )
      return { error }
    },

    // ลบการตั้งค่าชุด (ไม่กระทบสต็อกหรือประวัติ)
    async removeBundle(sku) {
      const { error } = await run(() => client.rpc('delete_product_bundle', { p_sku: sku }))
      return { error }
    },

    // --- ผังชั้นวาง (ข้อมูลตำแหน่ง ไม่ใช่ข้อมูลหลัก จึงลบได้) ---

    // โครงผังทั้งหมด: โซน + ช่องที่ตั้งค่าพิเศษ
    async listShelfLayout() {
      const zones = await run(() =>
        client.from('rack_zones').select(RACK_ZONE_COLUMNS).order('sort_order', { ascending: true }).order('code', { ascending: true }),
      )
      if (zones.error) return { zones: [], cells: [], error: zones.error }
      const cells = await fetchAll((from, to) =>
        client.from('rack_cells').select(RACK_CELL_COLUMNS).order('zone_code').order('col').order('level').range(from, to),
      )
      if (cells.error) return { zones: [], cells: [], error: cells.error }
      return { zones: (zones.data ?? []).map(toRackZone), cells: cells.rows.map(toRackCell), error: null }
    },

    // ทางเดิน/ทางเข้า/อาคารอื่นบนพื้นโกดัง (แสดงในมุมมอง 3D เท่านั้น)
    async listFloorFeatures() {
      const { data, error } = await run(() =>
        client.from('floor_features').select(FLOOR_FEATURE_COLUMNS).order('sort_order', { ascending: true }).order('id', { ascending: true }),
      )
      return { features: error ? [] : (data ?? []).map(toFloorFeature), error }
    },

    // สินค้าในช่องทั้งหมด (ใช้ทั้งหน้าผังและบรรทัด "ที่เก็บ" ในตารางสินค้า)
    async listPlacements() {
      const { rows, error } = await fetchAll((from, to) =>
        client.from('product_placements').select(PLACEMENT_COLUMNS).order('id', { ascending: true }).range(from, to),
      )
      return { placements: error ? [] : rows.map(toPlacement), error }
    },

    // เพิ่มโซนใหม่ (isNew) หรือแก้ชื่อ/ทางเดิน/ลำดับ ขนาดเปลี่ยนผ่าน resizeZone เท่านั้น
    async saveZone(zone) {
      const row = toRackZoneRow(zone)
      if (zone.isNew) {
        const { error } = await run(() => client.from('rack_zones').insert({ ...row, cols: zone.cols, levels: zone.levels }))
        return { error }
      }
      const { data, error } = await run(() => client.from('rack_zones').update(row).eq('code', zone.code).select('code'))
      if (error) return { error }
      return { error: data?.length ? null : ERROR_MESSAGE.NOT_FOUND }
    },

    // สถิติการเบิกออกต่อสินค้าตั้งแต่ fromDate ('YYYY-MM-DD') คำนวณในฐานข้อมูล
    async movementStats(fromDate) {
      const { data, error } = await run(() => client.rpc('shelf_movement_stats', { p_from: fromDate }))
      return { stats: error ? [] : (data ?? []).map(toMovementStat), error }
    },

    async resizeZone(code, cols, levels) {
      const { error } = await run(() => client.rpc('resize_rack_zone', { p_code: code, p_cols: cols, p_levels: levels }))
      return { error }
    },

    async deleteZone(code) {
      const { error } = await run(() => client.rpc('delete_rack_zone', { p_code: code }))
      return { error }
    },

    // ช่องที่ไม่มีชื่อ/สี/ไม่ถูกลบ = ลบแถวทิ้ง (กลับเป็นช่องปกติ)
    async saveCell(cell) {
      if (isPlainCell(cell)) {
        const { error } = await run(() =>
          client.from('rack_cells').delete().eq('zone_code', cell.zoneCode).eq('col', cell.col).eq('level', cell.level),
        )
        return { error }
      }
      const { error } = await run(() => client.from('rack_cells').upsert(toRackCellRow(cell), { onConflict: 'zone_code,col,level' }))
      return { error }
    },

    // วางสินค้าลงช่อง (มีอยู่แล้วในช่องเดิม = แก้จำนวน)
    async addPlacement(placement) {
      const { error } = await run(() =>
        client.from('product_placements').upsert(toPlacementRow(placement), { onConflict: 'product_id,zone_code,col,level' }),
      )
      return { error }
    },

    // แก้จำนวน หรือย้ายไปช่องอื่น
    async updatePlacement(placement) {
      const { product_id: _productId, ...row } = toPlacementRow(placement)
      const { data, error } = await run(() => client.from('product_placements').update(row).eq('id', placement.id).select('id'))
      if (error) return { error }
      return { error: data?.length ? null : ERROR_MESSAGE.NOT_FOUND }
    },

    async removePlacement(id) {
      const { error } = await run(() => client.from('product_placements').delete().eq('id', id))
      return { error }
    },

    // นำเข้าผังเดิม: โซน → ช่อง → สินค้า หยุดที่ขั้นแรกที่ผิดพลาด คืนจำนวนสินค้าที่วางได้
    async importShelf({ zones = [], cells = [], placements = [] }) {
      for (const zone of zones) {
        const saved = await this.saveZone(zone)
        if (saved.error) return { saved: 0, error: saved.error }
        if (!zone.isNew) {
          const resized = await this.resizeZone(zone.code, zone.cols, zone.levels)
          if (resized.error) return { saved: 0, error: `โซน ${zone.code}: ${resized.error}` }
        }
      }
      for (let i = 0; i < cells.length; i += IMPORT_BATCH_SIZE) {
        const batch = cells.slice(i, i + IMPORT_BATCH_SIZE).map(toRackCellRow)
        const { error } = await run(() => client.from('rack_cells').upsert(batch, { onConflict: 'zone_code,col,level' }))
        if (error) return { saved: 0, error }
      }
      let saved = 0
      for (let i = 0; i < placements.length; i += IMPORT_BATCH_SIZE) {
        const batch = placements.slice(i, i + IMPORT_BATCH_SIZE).map(toPlacementRow)
        const { error } = await run(() =>
          client.from('product_placements').upsert(batch, { onConflict: 'product_id,zone_code,col,level' }),
        )
        if (error) return { saved, error }
        saved += batch.length
      }
      return { saved, error: null }
    },

    // ยอดขายรายเดือนทั้งหมด (สินค้า ~ร้อยรายการ × 12 เดือนต่อปี) ดึงทีละ EXPORT_PAGE_SIZE
    async listMonthlySales() {
      const all = []
      for (let from = 0; from < EXPORT_MAX_ROWS; from += EXPORT_PAGE_SIZE) {
        const { data, error } = await run(() =>
          client
            .from('product_monthly_sales')
            .select(MONTHLY_SALES_COLUMNS)
            .order('product_id', { ascending: true })
            .order('year', { ascending: true })
            .order('month', { ascending: true })
            .range(from, from + EXPORT_PAGE_SIZE - 1),
        )
        if (error) return { sales: [], error }
        all.push(...data.map(toMonthlySale))
        if (data.length < EXPORT_PAGE_SIZE) break
      }
      return { sales: all, error: null }
    },

    // ต้นทุนต่อล็อต: อ่านได้เฉพาะ Developer / MD / ฝ่ายบัญชี (RLS) บทบาทอื่นได้รายการว่าง
    async listCostLots() {
      const { rows, error } = await fetchAll((from, to) =>
        client.from('product_cost_lots').select(LOT_COLUMNS).order('id', { ascending: true }).range(from, to),
      )
      return { lots: rows.map(toCostLot), error }
    },

    // มี id = แก้ล็อตเดิม ไม่มี = เพิ่มล็อต ฐานข้อมูลบันทึกประวัติให้เอง
    // แก้: ขอแถวกลับมาด้วย ล็อตที่คนอื่นลบไปแล้วจะแจ้งไม่พบ แทนที่จะเงียบ
    async saveCostLot(lot) {
      const { error } = await run(() =>
        lot.id
          ? client.from('product_cost_lots').update(toLotUpdateRow(lot)).eq('id', lot.id).select('id').single()
          : client.from('product_cost_lots').insert(toLotInsertRow(lot)),
      )
      return { error }
    },

    async deleteCostLot(id) {
      const { error } = await run(() => client.from('product_cost_lots').delete().eq('id', id))
      return { error }
    },

    // นำเข้าจากไฟล์บัญชี: แถวที่เคยนำเข้าแล้ว (import_key ซ้ำ) ข้าม ไม่ทับที่แก้ไว้
    async importCostLots(lots) {
      const { error } = await run(() =>
        client
          .from('product_cost_lots')
          .upsert(lots.map(toLotInsertRow), { onConflict: 'import_key', ignoreDuplicates: true }),
      )
      return { error }
    },

    // ประวัติการเพิ่ม/แก้/ลบล็อตของสินค้า ล่าสุดก่อน
    async listLotHistory(productId, limit = 20) {
      const { data, error } = await run(() =>
        client
          .from('product_cost_lot_history')
          .select(LOT_HISTORY_COLUMNS)
          .eq('product_id', productId)
          .order('changed_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(limit),
      )
      return { history: error ? [] : data.map(toLotHistory), error }
    },

    // นำเข้ายอดขายรายเดือน (admin): มีแล้วแก้ทับ ไม่มีเพิ่มใหม่ ทีละ IMPORT_BATCH_SIZE
    async upsertMonthlySales(sales) {
      let saved = 0
      for (let i = 0; i < sales.length; i += IMPORT_BATCH_SIZE) {
        const batch = sales.slice(i, i + IMPORT_BATCH_SIZE)
        const { error } = await run(() =>
          client.from('product_monthly_sales').upsert(batch.map(toMonthlySaleRow), { onConflict: 'product_id,year,month' }),
        )
        if (error) return { saved, error }
        saved += batch.length
      }
      return { saved, error: null }
    },

    // page เริ่มที่ 0 ล่าสุดก่อน dateFrom/dateTo = ช่วงวันที่ของรายการ ('YYYY-MM-DD' รวมวันนั้น ว่าง = ไม่จำกัด)
    async listMovements({ productId, type, dateFrom, dateTo, page = 0 } = {}) {
      const from = page * PAGE_SIZE
      const { data, error } = await run(() => {
        const query = filterMovements(client.from('stock_movements').select(MOVEMENT_COLUMNS), {
          productId,
          type,
          dateFrom,
          dateTo,
        })
        return query
          .order('movement_date', { ascending: false })
          .order('created_at', { ascending: false })
          // บันทึกพร้อมกันเวลาเท่ากัน: id ตัดสิน ให้ลำดับตรงกับ movement_balances และแบ่งหน้าไม่ซ้ำ
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1)
      })
      if (error) return { movements: [], hasMore: false, error }
      return { movements: await withBalances(client, data.map(toMovement)), hasMore: data.length === PAGE_SIZE, error: null }
    },

    // ทุกรายการตามตัวกรอง (สำหรับส่งออก Excel) ล่าสุดก่อน
    // balances: true = เติมคงเหลือหลังรายการด้วย (เฉพาะที่ต้องแสดง)
    async listAllMovements({ productId, type, dateFrom, dateTo, balances = false } = {}) {
      const all = []
      for (let from = 0; from < EXPORT_MAX_ROWS; from += EXPORT_PAGE_SIZE) {
        const { data, error } = await run(() => {
          const query = filterMovements(client.from('stock_movements').select(MOVEMENT_COLUMNS), {
            productId,
            type,
            dateFrom,
            dateTo,
          })
          return query
            .order('movement_date', { ascending: false })
            .order('created_at', { ascending: false })
            // รายการที่บันทึกพร้อมกันเวลาเท่ากัน ต้องมี id ตัดสิน ไม่งั้นแบ่งหน้าแล้วซ้ำ/ตกหล่น
            .order('id', { ascending: true })
            .range(from, from + EXPORT_PAGE_SIZE - 1)
        })
        if (error) return { movements: [], error }
        const rows = data.map(toMovement)
        all.push(...(balances ? await withBalances(client, rows) : rows))
        if (data.length < EXPORT_PAGE_SIZE) break
      }
      return { movements: all, error: null }
    },

    // สำรองข้อมูลอัตโนมัติ: ผลครั้งล่าสุด (ยังไม่เคยสำรองคืน log: null) อ่านได้เฉพาะ admin / store_qc
    async getLatestBackup() {
      const { data, error } = await run(() =>
        client.from('backup_log').select(BACKUP_LOG_COLUMNS).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      )
      return { log: error ? null : toBackupLog(data), error }
    },

    // สำเนา Google Drive: ผลครั้งล่าสุด (ยังไม่เคยตั้งค่าคืน log: null) อ่านได้เฉพาะ admin / store_qc
    async getLatestOffsite() {
      const { data, error } = await run(() =>
        client.from('offsite_log').select(OFFSITE_LOG_COLUMNS).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      )
      return { log: error ? null : toOffsiteLog(data), error }
    },

    // ไฟล์สำรองทุกชั้น [{ tier, name, path, size, updatedAt }] เรียงรายเดือน > รายสัปดาห์ > รายวัน
    async listBackupFiles() {
      const files = []
      for (const bucket of [BACKUP_BUCKET, COST_BACKUP_BUCKET]) {
        const cost = bucket === COST_BACKUP_BUCKET
        for (const tier of BACKUP_TIERS) {
          const { data, error } = await run(() => client.storage.from(bucket).list(tier, { limit: 100 }))
          // ผู้ที่ไม่มีสิทธิ์เห็นทุนได้รายการว่าง ถ้าอ่านส่วนราคาทุนพลาด ยังต้องเห็นไฟล์หลัก
          if (error && !cost) return { files: [], error }
          for (const item of data ?? []) {
            const path = `${tier}/${item.name}`
            if (parseBackupPath(path)) {
              files.push({
                tier,
                cost,
                name: item.name,
                path: cost ? costBackupPath(path) : path,
                size: item.metadata?.size ?? null,
                updatedAt: item.updated_at ?? null,
              })
            }
          }
        }
      }
      return { files: sortBackupFiles(files), error: null }
    },

    // ลิงก์ดาวน์โหลดชั่วคราว (ตั้งชื่อไฟล์ให้บอกชั้นและวันที่)
    async getBackupDownloadUrl(path) {
      const location = storageLocation(path)
      const { data, error } = await run(() =>
        client.storage.from(location.bucket).createSignedUrl(location.path, DOWNLOAD_URL_TTL, { download: downloadFileName(path) }),
      )
      return { url: error ? null : (data?.signedUrl ?? null), error }
    },

    // ไม่มี profile คืน profile: null (หน้าจอแสดง "ยังไม่ได้กำหนดบทบาท")
    // จัดการผู้ใช้ (admin / manager) ผ่าน Edge Function manage-users ซึ่งตรวจสิทธิ์ฝั่งเซิร์ฟเวอร์
    async listUsers() {
      const { data, error } = await invokeManageUsers(client, { action: 'list' })
      if (error) return { users: [], log: [], error }
      const users = (data?.users ?? []).map((u) => ({ ...u, banned: isBanned(u.bannedUntil) }))
      return { users, log: data?.log ?? [], error: null }
    },

    // input = { email, password, displayName, role } actorPassword = รหัสผ่านของคนที่กำลังใช้งาน
    async createUser(input, actorPassword) {
      const { error } = await invokeManageUsers(client, { action: 'create', ...input, actorPassword })
      return { error }
    },

    // changes = เฉพาะช่องที่เปลี่ยน (lib/userAdmin.js buildChanges)
    async updateUser(userId, changes, actorPassword) {
      const { error } = await invokeManageUsers(client, { action: 'update', userId, changes, actorPassword })
      return { error }
    },

    async getMyProfile(userId) {
      const { data, error } = await run(() =>
        client.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle(),
      )
      return { profile: error ? null : toProfile(data), error }
    },
  }
}
