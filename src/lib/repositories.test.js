import { describe, expect, it } from 'vitest'
import { MOVEMENT_COLUMNS, PRODUCT_COLUMNS, PROFILE_COLUMNS } from './mappers.js'
import { EXPORT_PAGE_SIZE, IMPORT_BATCH_SIZE, PAGE_SIZE, UPDATE_BATCH_SIZE, createRepository } from './repositories.js'
import { REPAIR_FILTER } from './stockRules.js'
import { ERROR_MESSAGE } from './supabaseErrors.js'

// supabase client จำลอง: บันทึกทุกการเรียกในโซ่คำสั่ง แล้วคืนผลที่กำหนด
const fakeClient = (result) => {
  const calls = []
  const builder = {
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  }
  for (const method of ['select', 'insert', 'upsert', 'update', 'delete', 'eq', 'in', 'is', 'gte', 'lte', 'order', 'range', 'single', 'maybeSingle']) {
    builder[method] = (...args) => {
      calls.push([method, ...args])
      return builder
    }
  }
  return {
    calls,
    from: (table) => {
      calls.push(['from', table])
      return builder
    },
    rpc: (name, params) => {
      calls.push(['rpc', name, params])
      return builder
    },
  }
}

const throwingClient = () => ({
  from: () => {
    throw new TypeError('Failed to fetch')
  },
  rpc: () => {
    throw new TypeError('Failed to fetch')
  },
})

const productRow = {
  id: 'p1',
  sku: 'DR-001',
  barcode: null,
  name: 'น้ำดื่ม',
  category: 'เครื่องดื่ม',
  unit: 'ขวด',
  reorder_point: '5.00',
  active: true,
  on_hand: '12.00',
}

const movementRow = {
  id: 'm1',
  product_id: 'p1',
  type: 'in',
  quantity: '3.00',
  movement_date: '2026-09-29',
  note: null,
  created_by: 'u1',
  created_at: '2026-09-29T03:00:00Z',
}

const newProduct = {
  sku: 'DR-002',
  barcode: '',
  name: 'โซดา',
  category: 'เครื่องดื่ม',
  unit: 'ขวด',
  reorderPoint: '2',
}

const outMovement = { productId: 'p1', type: 'out', quantity: '5', movementDate: '2026-09-29' }

describe('createRepository', () => {
  it('มีเฉพาะฟังก์ชันตามที่ออกแบบ ลบได้เฉพาะสินค้าผ่าน delete_products (และล็อตต้นทุน)', () => {
    const repo = createRepository(fakeClient({ data: [], error: null }))
    expect(Object.keys(repo).sort()).toEqual([
      'addPlacement',
      'createUser',
      'deleteCostLot',
      'deleteProducts',
      'deleteZone',
      'getBackupDownloadUrl',
      'getLatestBackup',
      'getLatestOffsite',
      'getLogoUrl',
      'getMyProfile',
      'importCostLots',
      'importShelf',
      'insertProducts',
      'listAllMovements',
      'listBackupFiles',
      'listBundles',
      'listCostLots',
      'listExpressIssued',
      'listExpressMappings',
      'listFloorFeatures',
      'listIssuedOrders',
      'listLotHistory',
      'listMonthlySales',
      'listMovements',
      'listPlacements',
      'listProducts',
      'listShelfLayout',
      'listUsers',
      'movementStats',
      'recordExpressIssue',
      'recordMovement',
      'recordMovements',
      'recordOnlineIssue',
      'removeBundle',
      'removePlacement',
      'removeProductImage',
      'resizeZone',
      'saveBundle',
      'saveCell',
      'saveCostLot',
      'saveProduct',
      'saveZone',
      'setProductActive',
      'setProductsActive',
      'setProductsCategory',
      'setReorderPoints',
      'signImageUrls',
      'updatePlacement',
      'updateUser',
      'uploadLogo',
      'uploadProductImage',
      'upsertMonthlySales',
    ])
  })

  it('ไม่เคยเรียก delete และไม่เขียนตรงเข้า stock_movements', async () => {
    const client = fakeClient({ data: [], error: null })
    const repo = createRepository(client)
    await repo.listProducts()
    await repo.listMovements()
    await repo.recordMovement(outMovement)
    const methods = client.calls.map(([method]) => method)
    expect(methods).not.toContain('delete')
    expect(methods).not.toContain('insert')
    expect(methods).not.toContain('update')
  })
})

describe('listProducts', () => {
  it('อ่านจาก product_stock เฉพาะที่เปิดใช้งาน เรียงตามชื่อ', async () => {
    const client = fakeClient({ data: [productRow], error: null })
    const { products, error } = await createRepository(client).listProducts()
    expect(error).toBeNull()
    expect(products[0]).toMatchObject({ id: 'p1', onHand: 12, reorderPoint: 5 })
    expect(client.calls).toEqual([
      ['from', 'product_stock'],
      ['select', PRODUCT_COLUMNS],
      ['eq', 'active', true],
      ['order', 'name', { ascending: true }],
      ['order', 'id', { ascending: true }],
      ['range', 0, EXPORT_PAGE_SIZE - 1],
    ])
  })

  it('includeInactive ไม่กรอง active', async () => {
    const client = fakeClient({ data: [], error: null })
    await createRepository(client).listProducts({ includeInactive: true })
    expect(client.calls.map(([method]) => method)).not.toContain('eq')
  })

  it('ผิดพลาด คืนรายการว่างและข้อความไทย', async () => {
    const client = fakeClient({ data: null, error: { code: '42501' } })
    expect(await createRepository(client).listProducts()).toEqual({ products: [], error: ERROR_MESSAGE.FORBIDDEN })
  })

  it('เชื่อมต่อไม่ได้ (โยน error) ไม่ล้ม คืนข้อความไทย', async () => {
    expect(await createRepository(throwingClient()).listProducts()).toEqual({
      products: [],
      error: ERROR_MESSAGE.NETWORK,
    })
  })
})

describe('saveProduct', () => {
  it('ไม่มี id = insert เฉพาะคอลัมน์ที่ grant', async () => {
    const client = fakeClient({ data: { id: 'p2' }, error: null })
    expect(await createRepository(client).saveProduct(newProduct)).toEqual({ id: 'p2', error: null })
    expect(client.calls.slice(0, 2)).toEqual([
      ['from', 'products'],
      ['insert', { sku: 'DR-002', barcode: null, name: 'โซดา', category: 'เครื่องดื่ม', unit: 'ขวด', reorder_point: 2, location: null }],
    ])
  })

  it('มี id = update ตาม id และไม่ส่ง id/active ใน payload', async () => {
    const client = fakeClient({ data: { id: 'p1' }, error: null })
    await createRepository(client).saveProduct({ ...newProduct, id: 'p1', onHand: 5, active: true })
    const [, payload] = client.calls.find(([method]) => method === 'update')
    expect(payload).not.toHaveProperty('id')
    expect(payload).not.toHaveProperty('active')
    expect(client.calls).toContainEqual(['eq', 'id', 'p1'])
  })

  it('SKU ซ้ำ คืนข้อความไทย', async () => {
    const client = fakeClient({ data: null, error: { code: '23505', message: 'violates "products_sku_unique"' } })
    expect(await createRepository(client).saveProduct(newProduct)).toEqual({
      id: null,
      error: ERROR_MESSAGE.DUPLICATE_SKU,
    })
  })
})

describe('setProductActive', () => {
  it('update เฉพาะ active ตาม id', async () => {
    const client = fakeClient({ data: { id: 'p1' }, error: null })
    expect(await createRepository(client).setProductActive('p1', false)).toEqual({ error: null })
    expect(client.calls.slice(0, 3)).toEqual([
      ['from', 'products'],
      ['update', { active: false }],
      ['eq', 'id', 'p1'],
    ])
  })

  it('ไม่มีสิทธิ์ (RLS กรองแถวออก) คืนข้อความไทย', async () => {
    const client = fakeClient({ data: null, error: { code: 'PGRST116' } })
    expect(await createRepository(client).setProductActive('p1', false)).toEqual({ error: ERROR_MESSAGE.NOT_FOUND })
  })
})

describe('setProductsCategory', () => {
  it('update หมวดหมู่ (ตัดช่องว่าง) ตาม id หลายรายการ', async () => {
    const client = fakeClient({ data: [{ id: 'p1' }, { id: 'p2' }], error: null })
    expect(await createRepository(client).setProductsCategory(['p1', 'p2'], ' เครื่องปั่น ')).toEqual({
      updated: 2,
      error: null,
    })
    expect(client.calls).toEqual([
      ['from', 'products'],
      ['update', { category: 'เครื่องปั่น' }],
      ['in', 'id', ['p1', 'p2']],
      ['select', 'id'],
    ])
  })

  it('แบ่งส่งทีละชุด', async () => {
    const ids = Array.from({ length: UPDATE_BATCH_SIZE + 1 }, (_, i) => `p${i}`)
    const client = fakeClient({ data: [], error: null })
    await createRepository(client).setProductsCategory(ids, 'x')
    // ชุดแรกได้ 0 แถว (ไม่ครบ) จึงหยุดทันที
    expect(client.calls.filter((c) => c[0] === 'in')).toHaveLength(1)
    expect(client.calls.find((c) => c[0] === 'in')[2]).toHaveLength(UPDATE_BATCH_SIZE)
  })

  it('บันทึกได้ไม่ครบ (RLS กรองแถวออก) คืนข้อความไม่มีสิทธิ์', async () => {
    const client = fakeClient({ data: [{ id: 'p1' }], error: null })
    expect(await createRepository(client).setProductsCategory(['p1', 'p2'], 'x')).toEqual({
      updated: 1,
      error: ERROR_MESSAGE.NOT_FOUND,
    })
  })
})

describe('setProductsActive', () => {
  it('update active ตาม id หลายรายการ', async () => {
    const client = fakeClient({ data: [{ id: 'p1' }, { id: 'p2' }], error: null })
    expect(await createRepository(client).setProductsActive(['p1', 'p2'], true)).toEqual({ updated: 2, error: null })
    expect(client.calls).toEqual([
      ['from', 'products'],
      ['update', { active: true }],
      ['in', 'id', ['p1', 'p2']],
      ['select', 'id'],
    ])
  })

  it('บันทึกได้ไม่ครบ (RLS กรองแถวออก) คืนข้อความไม่มีสิทธิ์', async () => {
    const client = fakeClient({ data: [{ id: 'p1' }], error: null })
    expect(await createRepository(client).setProductsActive(['p1', 'p2'], true)).toEqual({
      updated: 1,
      error: ERROR_MESSAGE.NOT_FOUND,
    })
  })
})

describe('setReorderPoints', () => {
  it('บันทึกครั้งเดียวต่อค่า', async () => {
    const client = fakeClient({ data: [{ id: 'x' }], error: null })
    const changes = [
      { id: 'a', reorderPoint: 3 },
      { id: 'b', reorderPoint: 8 },
    ]
    expect(await createRepository(client).setReorderPoints(changes)).toEqual({ updated: 2, error: null })
    expect(client.calls.filter((c) => c[0] === 'update')).toEqual([
      ['update', { reorder_point: 3 }],
      ['update', { reorder_point: 8 }],
    ])
  })

  it('ผิดพลาดหยุดทันที', async () => {
    const client = fakeClient({ data: null, error: { code: '42501' } })
    const { updated, error } = await createRepository(client).setReorderPoints([{ id: 'a', reorderPoint: 3 }])
    expect(updated).toBe(0)
    expect(error).toBeTruthy()
  })
})

describe('recordMovements', () => {
  const items = [
    { productId: 'p1', type: 'out', quantity: '2', note: 'ออนไลน์' },
    { productId: 'p2', type: 'out', quantity: '1.5', note: ' ' },
  ]

  it('ส่งทั้งใบเป็น rpc ครั้งเดียว (จำนวนเป็นตัวเลข หมายเหตุว่าง = null) และคืนจำนวนที่บันทึก', async () => {
    const client = fakeClient({ data: 2, error: null })
    expect(await createRepository(client).recordMovements({ items, movementDate: '2026-11-17' })).toEqual({ saved: 2, error: null })
    expect(client.calls).toEqual([
      [
        'rpc',
        'record_movements',
        {
          p_items: [
            { product_id: 'p1', type: 'out', quantity: 2, note: 'ออนไลน์' },
            { product_id: 'p2', type: 'out', quantity: 1.5, note: null },
          ],
          p_movement_date: '2026-11-17',
        },
      ],
    ])
  })

  it('ผิดพลาด: ไม่มีรายการไหนบันทึก (saved 0) และได้ข้อความไทย', async () => {
    const client = fakeClient({ data: null, error: { code: 'P0001', message: 'รายการที่ 2: คงเหลือไม่พอ (คงเหลือ 3)', hint: 'insufficient_stock' } })
    expect(await createRepository(client).recordMovements({ items, movementDate: '2026-11-17' })).toEqual({
      saved: 0,
      error: 'รายการที่ 2: คงเหลือไม่พอ (คงเหลือ 3)',
    })
  })
})

describe('เบิกออกจาก PDF', () => {
  it('listIssuedOrders: ค้นตามเลขคำสั่งซื้อไม่ซ้ำ ทีละชุด แปลงชื่อฟิลด์', async () => {
    const client = fakeClient({ data: [{ platform: 'shopee', order_no: 'S1', sku: 'GL-101I' }], error: null })
    const orderNos = [...Array.from({ length: UPDATE_BATCH_SIZE + 1 }, (_, i) => `O${i}`), 'O0']
    const { rows, error } = await createRepository(client).listIssuedOrders(orderNos)
    expect(error).toBeNull()
    expect(rows).toEqual([
      { platform: 'shopee', orderNo: 'S1', sku: 'GL-101I' },
      { platform: 'shopee', orderNo: 'S1', sku: 'GL-101I' },
    ])
    const ins = client.calls.filter((c) => c[0] === 'in')
    expect(ins.map((c) => c[2].length)).toEqual([UPDATE_BATCH_SIZE, 1])
    expect(client.calls[0]).toEqual(['from', 'online_issued_orders'])
  })

  it('recordOnlineIssue: rpc record_online_issue ส่งรายการและคำสั่งซื้อพร้อมกัน', async () => {
    const client = fakeClient({ data: 1, error: null })
    const orders = [{ platform: 'lazada', order_no: 'L1', sku: 'KB8A-VAB' }]
    const items = [{ productId: 'p1', type: 'out', quantity: '1', note: 'ออนไลน์' }]
    expect(await createRepository(client).recordOnlineIssue({ items, orders, movementDate: '2026-11-20' })).toEqual({ saved: 1, error: null })
    expect(client.calls).toEqual([
      [
        'rpc',
        'record_online_issue',
        { p_items: [{ product_id: 'p1', type: 'out', quantity: 1, note: 'ออนไลน์' }], p_orders: orders, p_movement_date: '2026-11-20' },
      ],
    ])
  })

  it('recordOnlineIssue: คำสั่งซื้อซ้ำได้ข้อความจากฐานข้อมูลพร้อมเลขคำสั่งซื้อ', async () => {
    const client = fakeClient({ data: null, error: { code: 'P0001', message: 'มีคำสั่งซื้อที่เบิกไปแล้ว: L1', hint: 'duplicate_order' } })
    const result = await createRepository(client).recordOnlineIssue({ items: [], orders: [], movementDate: null })
    expect(result).toEqual({ saved: 0, error: 'มีคำสั่งซื้อที่เบิกไปแล้ว: L1' })
  })

  it('ชนกันพร้อมกันพอดี (unique violation) ได้ข้อความคำสั่งซื้อซ้ำ', async () => {
    const error = { code: '23505', message: 'duplicate key value violates unique constraint "online_issued_orders_pkey"' }
    const client = fakeClient({ data: null, error })
    const result = await createRepository(client).recordOnlineIssue({ items: [], orders: [], movementDate: null })
    expect(result.error).toBe(ERROR_MESSAGE.DUPLICATE_ORDER)
  })
})

describe('ชุดสินค้า', () => {
  it('listBundles: ดึงชุดพร้อมชิ้นส่วน แปลงจำนวนเป็นตัวเลข', async () => {
    const client = fakeClient({ data: [{ sku: 'GL-203R-P1', updated_at: 't', product_bundle_items: [{ product_id: 'p1', quantity: '1.00' }] }], error: null })
    expect(await createRepository(client).listBundles()).toEqual({
      bundles: [{ sku: 'GL-203R-P1', updatedAt: 't', items: [{ productId: 'p1', quantity: 1 }] }],
      error: null,
    })
    expect(client.calls[0]).toEqual(['from', 'product_bundles'])
  })

  it('saveBundle / removeBundle เรียก rpc ไม่ลบตารางตรง', async () => {
    const client = fakeClient({ data: 'GL-203R-P1', error: null })
    const repo = createRepository(client)
    await repo.saveBundle({ sku: 'GL-203R-P1', items: [{ productId: 'p1', quantity: '2' }], oldSku: null })
    await repo.removeBundle('GL-203R-P1')
    expect(client.calls).toEqual([
      ['rpc', 'save_product_bundle', { p_sku: 'GL-203R-P1', p_items: [{ product_id: 'p1', quantity: 2 }], p_old_sku: null }],
      ['rpc', 'delete_product_bundle', { p_sku: 'GL-203R-P1' }],
    ])
  })

  it('รหัสชุดซ้ำได้ข้อความไทย', async () => {
    const client = fakeClient({ data: null, error: { code: 'P0001', message: 'รหัสชุด X มีอยู่แล้ว', hint: 'bundle_duplicate' } })
    expect((await createRepository(client).saveBundle({ sku: 'X', items: [] })).error).toBe('รหัสชุด X มีอยู่แล้ว')
  })
})

describe('recordMovement', () => {
  it('เรียก record_movement แปลงจำนวนเป็นตัวเลข และหมายเหตุว่างเป็น null', async () => {
    const client = fakeClient({ data: movementRow, error: null })
    const { movement, error } = await createRepository(client).recordMovement({
      productId: 'p1',
      type: 'in',
      quantity: '3',
      movementDate: '2026-09-29',
      note: '  ',
    })
    expect(error).toBeNull()
    expect(movement).toMatchObject({ id: 'm1', quantity: 3 })
    expect(client.calls[0]).toEqual([
      'rpc',
      'record_movement',
      {
        p_product_id: 'p1',
        p_type: 'in',
        p_quantity: 3,
        p_movement_date: '2026-09-29',
        p_note: null,
        p_warehouse_id: null,
      },
    ])
  })

  it('ไม่ส่งคลังย่อยแม้มี warehouseId ติดมา (คลังย่อยเลิกใช้)', async () => {
    const client = fakeClient({ data: movementRow, error: null })
    await createRepository(client).recordMovement({ ...outMovement, warehouseId: 'w1' })
    expect(client.calls[0][2]).toMatchObject({ p_warehouse_id: null })
  })

  it('ตัดช่องว่างหมายเหตุ และปรับยอดติดลบได้', async () => {
    const client = fakeClient({ data: movementRow, error: null })
    await createRepository(client).recordMovement({
      productId: 'p1',
      type: 'adjust',
      quantity: '-1',
      movementDate: '2026-09-29',
      note: ' นับใหม่ ',
    })
    expect(client.calls[0][2]).toMatchObject({ p_quantity: -1, p_note: 'นับใหม่' })
  })

  it('คงเหลือไม่พอ คืนข้อความไทยจากฐานข้อมูล', async () => {
    const error = { code: 'P0001', message: 'จำนวนคงเหลือไม่พอ (คงเหลือ 1.00)', hint: 'insufficient_stock' }
    const client = fakeClient({ data: null, error })
    expect(await createRepository(client).recordMovement(outMovement)).toEqual({
      movement: null,
      error: 'จำนวนคงเหลือไม่พอ (คงเหลือ 1.00)',
    })
  })
})

describe('listMovements', () => {
  it('PAGE_SIZE = 50', () => {
    expect(PAGE_SIZE).toBe(50)
  })

  it('ล่าสุดก่อน โหลดหน้าแรก', async () => {
    const client = fakeClient({ data: [movementRow], error: null })
    const { movements, hasMore, error } = await createRepository(client).listMovements()
    expect(error).toBeNull()
    expect(movements).toHaveLength(1)
    expect(hasMore).toBe(false)
    expect(client.calls).toEqual([
      ['from', 'stock_movements'],
      ['select', MOVEMENT_COLUMNS],
      ['order', 'movement_date', { ascending: false }],
      ['order', 'created_at', { ascending: false }],
      ['order', 'id', { ascending: true }],
      ['range', 0, PAGE_SIZE - 1],
      ['rpc', 'movement_balances', { p_ids: ['m1'] }],
    ])
  })

  // ตารางกับ rpc คืนผลคนละชุด
  const balanceClient = (rpcResult) => {
    const client = fakeClient({ data: [movementRow, { ...movementRow, id: 'm2' }], error: null })
    client.rpc = () => Promise.resolve(rpcResult)
    return client
  }

  it('เติมคงเหลือหลังรายการ (0 ไม่ใช่ไม่ทราบ)', async () => {
    const client = balanceClient({ data: [{ id: 'm2', balance: '7.50' }, { id: 'm1', balance: 0 }], error: null })
    const { movements } = await createRepository(client).listMovements()
    expect(movements.map((m) => m.balance)).toEqual([0, 7.5])
  })

  it('คำนวณคงเหลือไม่สำเร็จ ยังแสดงประวัติได้', async () => {
    const client = balanceClient({ data: null, error: { code: 'PGRST202' } })
    const { movements, error } = await createRepository(client).listMovements()
    expect(error).toBeNull()
    expect(movements.map((m) => m.balance)).toEqual([null, null])
  })

  it('กรองตามสินค้าและประเภท และหน้าถัดไป', async () => {
    const client = fakeClient({ data: [], error: null })
    await createRepository(client).listMovements({ productId: 'p1', type: 'out', page: 2 })
    expect(client.calls).toContainEqual(['eq', 'product_id', 'p1'])
    expect(client.calls).toContainEqual(['eq', 'type', 'out'])
    expect(client.calls).toContainEqual(['range', 2 * PAGE_SIZE, 3 * PAGE_SIZE - 1])
  })

  it('กรองช่วงวันที่ของรายการ (รวมวันต้นและวันท้าย)', async () => {
    const client = fakeClient({ data: [], error: null })
    await createRepository(client).listMovements({ dateFrom: '2026-11-01', dateTo: '2026-11-30' })
    expect(client.calls).toContainEqual(['gte', 'movement_date', '2026-11-01'])
    expect(client.calls).toContainEqual(['lte', 'movement_date', '2026-11-30'])
  })

  it('ไม่ระบุวันที่ ไม่กรองวันที่', async () => {
    const client = fakeClient({ data: [], error: null })
    await createRepository(client).listMovements({ dateFrom: '', dateTo: '' })
    expect(client.calls.some(([m]) => m === 'gte' || m === 'lte')).toBe(false)
  })

  it('ได้ครบหน้า = อาจมีหน้าถัดไป', async () => {
    const client = fakeClient({ data: Array.from({ length: PAGE_SIZE }, () => movementRow), error: null })
    expect((await createRepository(client).listMovements()).hasMore).toBe(true)
  })

  it('ผิดพลาด คืนรายการว่าง', async () => {
    const client = fakeClient({ data: null, error: { code: 'PGRST301' } })
    expect(await createRepository(client).listMovements()).toEqual({
      movements: [],
      hasMore: false,
      error: ERROR_MESSAGE.SESSION_EXPIRED,
    })
  })
})

describe('getMyProfile', () => {
  it('อ่าน profile ของผู้ใช้ตาม id', async () => {
    const client = fakeClient({ data: { id: 'u1', display_name: 'สมชาย', role: 'staff' }, error: null })
    expect(await createRepository(client).getMyProfile('u1')).toEqual({
      profile: { id: 'u1', displayName: 'สมชาย', role: 'staff' },
      error: null,
    })
    expect(client.calls).toEqual([
      ['from', 'profiles'],
      ['select', PROFILE_COLUMNS],
      ['eq', 'id', 'u1'],
      ['maybeSingle'],
    ])
  })

  it('ไม่มี profile คืน null ไม่ใช่ error', async () => {
    const client = fakeClient({ data: null, error: null })
    expect(await createRepository(client).getMyProfile('u1')).toEqual({ profile: null, error: null })
  })
})

describe('listAllMovements', () => {
  // client ที่คืนผลต่างกันตามลำดับการเรียก (แต่ละ await ได้หน้าถัดไป)
  const pagedClient = (pages) => {
    const client = fakeClient(null)
    let call = 0
    const builder = client.from('stock_movements')
    client.calls.length = 0
    builder.then = (resolve, reject) => {
      const result = pages[Math.min(call, pages.length - 1)]
      call += 1
      return Promise.resolve(result).then(resolve, reject)
    }
    return client
  }

  it('ดึงทีละ EXPORT_PAGE_SIZE จนได้น้อยกว่าหนึ่งหน้า แล้วรวมกัน', async () => {
    const full = Array.from({ length: EXPORT_PAGE_SIZE }, () => movementRow)
    const client = pagedClient([
      { data: full, error: null },
      { data: [movementRow], error: null },
    ])
    const { movements, error } = await createRepository(client).listAllMovements({
      productId: 'p1',
      type: 'out',
      dateFrom: '2026-10-01',
    })
    expect(error).toBeNull()
    expect(movements).toHaveLength(EXPORT_PAGE_SIZE + 1)
    const ranges = client.calls.filter(([m]) => m === 'range')
    expect(ranges).toEqual([
      ['range', 0, EXPORT_PAGE_SIZE - 1],
      ['range', EXPORT_PAGE_SIZE, 2 * EXPORT_PAGE_SIZE - 1],
    ])
    expect(client.calls).toContainEqual(['eq', 'product_id', 'p1'])
    expect(client.calls).toContainEqual(['eq', 'type', 'out'])
    expect(client.calls).toContainEqual(['gte', 'movement_date', '2026-10-01'])
    expect(client.calls.some(([m]) => m === 'lte')).toBe(false)
  })

  it('เติมคงเหลือเฉพาะเมื่อขอ', async () => {
    const plain = fakeClient({ data: [movementRow], error: null })
    await createRepository(plain).listAllMovements()
    expect(plain.calls.some(([m]) => m === 'rpc')).toBe(false)
    const client = fakeClient({ data: [{ ...movementRow, balance: '4' }], error: null })
    const { movements } = await createRepository(client).listAllMovements({ balances: true })
    expect(movements[0].balance).toBe(4)
  })

  it('ผิดพลาดกลางทาง คืนรายการว่างและข้อความไทย', async () => {
    const full = Array.from({ length: EXPORT_PAGE_SIZE }, () => movementRow)
    const client = pagedClient([
      { data: full, error: null },
      { data: null, error: { code: 'PGRST301' } },
    ])
    expect(await createRepository(client).listAllMovements()).toEqual({
      movements: [],
      error: ERROR_MESSAGE.SESSION_EXPIRED,
    })
  })
})

describe('insertProducts', () => {
  const products = Array.from({ length: IMPORT_BATCH_SIZE + 1 }, (_, i) => ({ ...newProduct, sku: `SKU-${i}` }))

  it('insert เป็นชุดละ IMPORT_BATCH_SIZE เฉพาะคอลัมน์ที่ grant', async () => {
    const client = fakeClient({ data: null, error: null })
    expect(await createRepository(client).insertProducts(products)).toEqual({ inserted: IMPORT_BATCH_SIZE + 1, error: null })
    const inserts = client.calls.filter(([m]) => m === 'insert')
    expect(inserts.map(([, rows]) => rows.length)).toEqual([IMPORT_BATCH_SIZE, 1])
    expect(Object.keys(inserts[0][1][0]).sort()).toEqual(['barcode', 'category', 'location', 'name', 'reorder_point', 'sku', 'unit'])
    expect(client.calls.filter(([m]) => m === 'from').every(([, t]) => t === 'products')).toBe(true)
  })

  it('ชุดไหนผิดพลาด หยุดทันที และบอกว่าบันทึกไปแล้วกี่รายการ', async () => {
    let call = 0
    const client = fakeClient(null)
    const builder = client.from('products')
    client.calls.length = 0
    builder.then = (resolve, reject) => {
      const result = call === 0 ? { data: null, error: null } : { data: null, error: { code: '42501' } }
      call += 1
      return Promise.resolve(result).then(resolve, reject)
    }
    expect(await createRepository(client).insertProducts(products)).toEqual({
      inserted: IMPORT_BATCH_SIZE,
      error: ERROR_MESSAGE.FORBIDDEN,
    })
  })

  it('ไม่มีรายการ ไม่เรียกฐานข้อมูล', async () => {
    const client = fakeClient({ data: null, error: null })
    expect(await createRepository(client).insertProducts([])).toEqual({ inserted: 0, error: null })
    expect(client.calls).toEqual([])
  })
})

describe('listProducts หลายหน้า', () => {
  it('สินค้าเกิน 1000 รายการ (ขีดจำกัดต่อครั้งของ Supabase) ดึงต่อจนครบ', async () => {
    const full = Array.from({ length: EXPORT_PAGE_SIZE }, (_, i) => ({ ...productRow, id: `p${i}` }))
    let call = 0
    const client = fakeClient(null)
    const builder = client.from('product_stock')
    client.calls.length = 0
    builder.then = (resolve, reject) => {
      const result = call === 0 ? { data: full, error: null } : { data: [productRow], error: null }
      call += 1
      return Promise.resolve(result).then(resolve, reject)
    }
    const { products, error } = await createRepository(client).listProducts({ includeInactive: true })
    expect(error).toBeNull()
    expect(products).toHaveLength(EXPORT_PAGE_SIZE + 1)
    expect(client.calls.filter(([m]) => m === 'range')).toEqual([
      ['range', 0, EXPORT_PAGE_SIZE - 1],
      ['range', EXPORT_PAGE_SIZE, 2 * EXPORT_PAGE_SIZE - 1],
    ])
  })
})

// storage จำลอง: บันทึกการเรียก และคืนผลตามชื่อฟังก์ชัน
const withStorage = (client, results = {}) => {
  client.storage = {
    from: (bucket) => {
      const call = (name) => async (...args) => {
        client.calls.push(['storage', bucket, name, ...args])
        return results[name] ?? { data: null, error: null }
      }
      return {
        upload: call('upload'),
        remove: call('remove'),
        createSignedUrls: call('createSignedUrls'),
        createSignedUrl: call('createSignedUrl'),
        list: async (...args) => {
          client.calls.push(['storage', bucket, 'list', ...args])
          const result = results.list
          return (typeof result === 'function' ? result(...args) : result) ?? { data: [], error: null }
        },
      }
    },
  }
  return client
}

const storageCalls = (client) => client.calls.filter(([kind]) => kind === 'storage')

describe('โลโก้ร้าน', () => {
  it('ขอลิงก์โลโก้ ไม่มีไฟล์คืน null', async () => {
    const client = withStorage(fakeClient(), { createSignedUrl: { data: null, error: { message: 'Object not found' } } })
    expect(await createRepository(client).getLogoUrl()).toEqual({ url: null })
  })

  it('ขอลิงก์โลโก้สำเร็จ', async () => {
    const client = withStorage(fakeClient(), { createSignedUrl: { data: { signedUrl: 'https://x/logo' }, error: null } })
    expect(await createRepository(client).getLogoUrl()).toEqual({ url: 'https://x/logo' })
    expect(storageCalls(client)[0]).toEqual(['storage', 'product-images', 'createSignedUrl', 'branding/logo.jpg', 3600])
  })

  it('อัปโหลดโลโก้เขียนทับไฟล์เดิม', async () => {
    const client = withStorage(fakeClient())
    const blob = { size: 10, type: 'image/jpeg' }
    expect(await createRepository(client).uploadLogo(blob)).toEqual({ error: null })
    expect(storageCalls(client)[0]).toEqual([
      'storage',
      'product-images',
      'upload',
      'branding/logo.jpg',
      blob,
      { contentType: 'image/jpeg', upsert: true, cacheControl: '60' },
    ])
  })
})

describe('uploadProductImage', () => {
  const blob = { size: 1000, type: 'image/jpeg' }

  it('อัปโหลดไฟล์ใหม่ แล้วบันทึก image_path และลบรูปเก่า', async () => {
    const client = withStorage(fakeClient({ data: { id: 'p1' }, error: null }))
    const { imagePath, error } = await createRepository(client).uploadProductImage({ id: 'p1', imagePath: 'p1/old.jpg' }, blob)
    expect(error).toBeNull()
    expect(imagePath).toMatch(/^p1\/\d+\.jpg$/)
    const [upload, remove] = storageCalls(client)
    expect(upload).toEqual(['storage', 'product-images', 'upload', imagePath, blob, { contentType: 'image/jpeg', upsert: false }])
    expect(remove).toEqual(['storage', 'product-images', 'remove', ['p1/old.jpg']])
    expect(client.calls).toContainEqual(['update', { image_path: imagePath }])
    expect(client.calls).toContainEqual(['eq', 'id', 'p1'])
  })

  it('ไม่มีรูปเก่า ไม่เรียกลบ', async () => {
    const client = withStorage(fakeClient({ data: { id: 'p1' }, error: null }))
    await createRepository(client).uploadProductImage({ id: 'p1', imagePath: null }, blob)
    expect(storageCalls(client).map((c) => c[2])).toEqual(['upload'])
  })

  it('อัปโหลดไม่สำเร็จ ไม่แก้ตารางสินค้า', async () => {
    const client = withStorage(fakeClient({ data: { id: 'p1' }, error: null }), {
      upload: { data: null, error: { statusCode: '403', message: 'new row violates row-level security policy' } },
    })
    const result = await createRepository(client).uploadProductImage({ id: 'p1', imagePath: null }, blob)
    expect(result.imagePath).toBeNull()
    expect(result.error).toBeTruthy()
    expect(client.calls.map(([m]) => m)).not.toContain('update')
  })

  it('บันทึก image_path ไม่สำเร็จ ลบไฟล์ที่เพิ่งอัปโหลดทิ้ง และไม่ลบรูปเก่า', async () => {
    const client = withStorage(fakeClient({ data: null, error: { code: '42501' } }))
    const result = await createRepository(client).uploadProductImage({ id: 'p1', imagePath: 'p1/old.jpg' }, blob)
    expect(result).toEqual({ imagePath: null, error: ERROR_MESSAGE.FORBIDDEN })
    const removes = storageCalls(client).filter((c) => c[2] === 'remove')
    expect(removes).toHaveLength(1)
    expect(removes[0][3][0]).not.toBe('p1/old.jpg')
  })
})

describe('removeProductImage', () => {
  it('ล้าง image_path แล้วลบไฟล์', async () => {
    const client = withStorage(fakeClient({ data: { id: 'p1' }, error: null }))
    expect(await createRepository(client).removeProductImage({ id: 'p1', imagePath: 'p1/a.jpg' })).toEqual({ error: null })
    expect(client.calls).toContainEqual(['update', { image_path: null }])
    expect(storageCalls(client)).toEqual([['storage', 'product-images', 'remove', ['p1/a.jpg']]])
  })

  it('ล้างไม่สำเร็จ ไม่ลบไฟล์', async () => {
    const client = withStorage(fakeClient({ data: null, error: { code: '42501' } }))
    expect(await createRepository(client).removeProductImage({ id: 'p1', imagePath: 'p1/a.jpg' })).toEqual({
      error: ERROR_MESSAGE.FORBIDDEN,
    })
    expect(storageCalls(client)).toEqual([])
  })
})

describe('signImageUrls', () => {
  it('ขอ signed URL ทีเดียวหลายรูป คืนเป็น { path: url }', async () => {
    const client = withStorage(fakeClient(null), {
      createSignedUrls: {
        data: [
          { path: 'p1/a.jpg', signedUrl: 'https://x/a', error: null },
          { path: 'p2/b.jpg', signedUrl: null, error: 'not found' },
        ],
        error: null,
      },
    })
    expect(await createRepository(client).signImageUrls(['p1/a.jpg', 'p2/b.jpg'])).toEqual({
      urls: { 'p1/a.jpg': 'https://x/a' },
      error: null,
    })
    expect(storageCalls(client)[0]).toEqual(['storage', 'product-images', 'createSignedUrls', ['p1/a.jpg', 'p2/b.jpg'], 3600])
  })

  it('ไม่มีรูป ไม่เรียก storage', async () => {
    const client = withStorage(fakeClient(null))
    expect(await createRepository(client).signImageUrls([])).toEqual({ urls: {}, error: null })
    expect(storageCalls(client)).toEqual([])
  })
})

describe('ยอดขายรายเดือน', () => {
  it('listMonthlySales แปลงแถวเป็นตัวเลข', async () => {
    const client = fakeClient({ data: [{ product_id: 'p1', year: 2026, month: '1', quantity: '205.00' }], error: null })
    expect(await createRepository(client).listMonthlySales()).toEqual({
      sales: [{ productId: 'p1', year: 2026, month: 1, quantity: 205 }],
      error: null,
    })
    expect(client.calls[0]).toEqual(['from', 'product_monthly_sales'])
  })

  it('upsertMonthlySales ทีละชุด แก้ทับตาม product_id, year, month', async () => {
    const client = fakeClient({ data: null, error: null })
    const sales = Array.from({ length: IMPORT_BATCH_SIZE + 1 }, (_, i) => ({ productId: `p${i}`, year: 2026, month: 1, quantity: 1 }))
    expect(await createRepository(client).upsertMonthlySales(sales)).toEqual({ saved: IMPORT_BATCH_SIZE + 1, error: null })
    const upserts = client.calls.filter(([m]) => m === 'upsert')
    expect(upserts.map(([, rows]) => rows.length)).toEqual([IMPORT_BATCH_SIZE, 1])
    expect(upserts[0][2]).toEqual({ onConflict: 'product_id,year,month' })
    expect(Object.keys(upserts[0][1][0]).sort()).toEqual(['month', 'product_id', 'quantity', 'updated_at', 'year'])
  })

  it('ผิดพลาด คืนข้อความไทยและจำนวนที่บันทึกแล้ว', async () => {
    const client = fakeClient({ data: null, error: { code: '42501' } })
    const { saved, error } = await createRepository(client).upsertMonthlySales([{ productId: 'p', year: 2026, month: 1, quantity: 1 }])
    expect(saved).toBe(0)
    expect(error).toBe(ERROR_MESSAGE.FORBIDDEN)
  })
})

describe('ตัวกรองรายการซ่อมทั้งหมด', () => {
  it('listMovements ใช้ in กับ 3 ประเภทการซ่อม', async () => {
    const client = fakeClient({ data: [], error: null })
    await createRepository(client).listMovements({ type: REPAIR_FILTER })
    expect(client.calls).toContainEqual(['in', 'type', ['to_repair', 'repaired', 'write_off']])
    expect(client.calls.some(([m, col]) => m === 'eq' && col === 'type')).toBe(false)
  })

  it('listAllMovements (ส่งออก) ใช้ตัวกรองเดียวกัน', async () => {
    const client = fakeClient({ data: [], error: null })
    await createRepository(client).listAllMovements({ type: REPAIR_FILTER })
    expect(client.calls).toContainEqual(['in', 'type', ['to_repair', 'repaired', 'write_off']])
  })
})


describe('deleteProducts', () => {
  it('เรียก delete_products แล้วลบไฟล์รูปของสินค้าที่ลบ', async () => {
    const client = withStorage(
      fakeClient({ data: [{ id: 'p1', sku: 'A', image_path: 'p1/1.jpg' }, { id: 'p2', sku: 'B', image_path: null }], error: null }),
    )
    expect(await createRepository(client).deleteProducts(['p1', 'p2'])).toEqual({ deleted: 2, error: null })
    expect(client.calls[0]).toEqual(['rpc', 'delete_products', { p_ids: ['p1', 'p2'] }])
    expect(storageCalls(client)).toEqual([['storage', 'product-images', 'remove', ['p1/1.jpg']]])
  })

  it('สินค้ายังเปิดใช้งาน ได้ข้อความจากฐานข้อมูล ไม่ลบรูป', async () => {
    const client = withStorage(
      fakeClient({ data: null, error: { code: 'P0001', message: 'ต้องปิดใช้งานก่อนจึงจะลบได้: A', hint: 'product_delete_active' } }),
    )
    expect(await createRepository(client).deleteProducts(['p1'])).toEqual({ deleted: 0, error: 'ต้องปิดใช้งานก่อนจึงจะลบได้: A' })
    expect(storageCalls(client)).toEqual([])
  })
})

describe('ผังชั้นวาง', () => {
  it('listShelfLayout: แปลงโซนและช่องเป็น camelCase', async () => {
    const client = fakeClient({
      data: [{ code: 'A', name: null, cols: 12, levels: 6, gap_after: [2, 4], sort_order: 1, zone_code: 'A', col: 1, level: 6, label: 'หน้า', color: '200', removed: false }],
      error: null,
    })
    const { zones, cells, error } = await createRepository(client).listShelfLayout()
    expect(error).toBeNull()
    expect(zones[0]).toEqual({ code: 'A', name: '', cols: 12, levels: 6, gapAfter: [2, 4], sortOrder: 1, floorX: null, floorY: null, rotationDeg: 0, colsReversed: false })
    expect(cells[0]).toEqual({ zoneCode: 'A', col: 1, level: 6, label: 'หน้า', color: '200', removed: false })
    expect(client.calls.filter(([m]) => m === 'from').map(([, t]) => t)).toEqual(['rack_zones', 'rack_cells'])
  })

  it('listFloorFeatures: แปลงเป็นตัวเลขและ camelCase', async () => {
    const client = fakeClient({
      data: [
        { id: 'f1', kind: 'entrance', x: '24.0', z: '7.95', w: '2.2', d: '1.2', heading_deg: 180, label: 'ทางเข้า', sort_order: 6 },
        { id: 'f2', kind: 'model', x: '20.9', z: '11.9', w: '2.6', d: '4', heading_deg: 0, label: null, asset: 'praxair-tanks', sort_order: 8 },
      ],
      error: null,
    })
    const { features, error } = await createRepository(client).listFloorFeatures()
    expect(error).toBeNull()
    expect(features).toEqual([
      { id: 'f1', kind: 'entrance', x: 24, z: 7.95, w: 2.2, d: 1.2, headingDeg: 180, label: 'ทางเข้า', asset: null },
      { id: 'f2', kind: 'model', x: 20.9, z: 11.9, w: 2.6, d: 4, headingDeg: 0, label: '', asset: 'praxair-tanks' },
    ])
    expect(client.calls.filter(([m]) => m === 'from').map(([, t]) => t)).toEqual(['floor_features'])
  })

  it('listPlacements: qty ว่าง = null', async () => {
    const client = fakeClient({ data: [{ id: 'x', product_id: 'p1', zone_code: 'A', col: 2, level: 1, qty: null }], error: null })
    expect((await createRepository(client).listPlacements()).placements).toEqual([
      { id: 'x', productId: 'p1', zoneCode: 'A', col: 2, level: 1, qty: null },
    ])
  })

  it('addPlacement: upsert ตามสินค้า+ช่อง', async () => {
    const client = fakeClient({ data: null, error: null })
    await createRepository(client).addPlacement({ productId: 'p1', zoneCode: 'A', col: 3, level: 2, qty: '' })
    expect(client.calls).toEqual([
      ['from', 'product_placements'],
      ['upsert', { product_id: 'p1', zone_code: 'A', col: 3, level: 2, qty: null }, { onConflict: 'product_id,zone_code,col,level' }],
    ])
  })

  it('updatePlacement: ไม่มีแถวกลับมา = ไม่พบ/ไม่มีสิทธิ์', async () => {
    const client = fakeClient({ data: [], error: null })
    const { error } = await createRepository(client).updatePlacement({ id: 'x', productId: 'p1', zoneCode: 'A', col: 1, level: 1, qty: 3 })
    expect(error).toBe(ERROR_MESSAGE.NOT_FOUND)
    expect(client.calls[1]).toEqual(['update', { zone_code: 'A', col: 1, level: 1, qty: 3 }])
  })

  it('saveCell: ช่องว่างเปล่าลบแถวทิ้ง มีค่า upsert', async () => {
    const plain = fakeClient({ data: null, error: null })
    await createRepository(plain).saveCell({ zoneCode: 'A', col: 1, level: 2, label: '', color: null, removed: false })
    expect(plain.calls.map(([m]) => m)).toEqual(['from', 'delete', 'eq', 'eq', 'eq'])

    const custom = fakeClient({ data: null, error: null })
    await createRepository(custom).saveCell({ zoneCode: 'A', col: 1, level: 2, label: ' ป้าย ', color: 'gray', removed: false })
    expect(custom.calls[1]).toEqual([
      'upsert',
      { zone_code: 'A', col: 1, level: 2, label: 'ป้าย', color: 'gray', removed: false },
      { onConflict: 'zone_code,col,level' },
    ])
  })

  it('saveZone: โซนใหม่ insert พร้อมขนาด โซนเดิม update', async () => {
    const created = fakeClient({ data: null, error: null })
    await createRepository(created).saveZone({ code: 'G', name: '', cols: 5, levels: 4, gapAfter: [], sortOrder: 7, isNew: true })
    expect(created.calls[1][0]).toBe('insert')
    expect(created.calls[1][1]).toMatchObject({ code: 'G', name: null, cols: 5, levels: 4, gap_after: [], sort_order: 7 })

    const updated = fakeClient({ data: [{ code: 'A' }], error: null })
    expect(await createRepository(updated).saveZone({ code: 'A', name: 'หน้าร้าน', gapAfter: [2], sortOrder: 1 })).toEqual({ error: null })
    expect(updated.calls[1][1]).not.toHaveProperty('cols')
  })

  it('saveZone: บันทึกตำแหน่งบนพื้นเมื่อส่งมาเท่านั้น', async () => {
    const client = fakeClient({ data: [{ code: 'A' }], error: null })
    const repo = createRepository(client)
    await repo.saveZone({ code: 'A', name: '', gapAfter: [], sortOrder: 1, floorX: 1.5, floorY: 0, rotationDeg: 90, colsReversed: true })
    await repo.saveZone({ code: 'A', name: '', gapAfter: [], sortOrder: 1 })
    const updates = client.calls.filter(([m]) => m === 'update').map(([, row]) => row)
    expect(updates[0]).toMatchObject({ floor_x: 1.5, floor_y: 0, rotation_deg: 90, cols_reversed: true })
    expect(updates[1]).not.toHaveProperty('floor_x')
    expect(updates[1]).not.toHaveProperty('cols_reversed')
  })

  it('movementStats: สถิติการเบิกผ่าน rpc', async () => {
    const client = fakeClient({ data: [{ product_id: 'p1', picks: '12', qty: '30.5', last_date: '2026-12-01' }], error: null })
    const { stats, error } = await createRepository(client).movementStats('2026-09-04')
    expect(error).toBeNull()
    expect(stats).toEqual([{ productId: 'p1', picks: 12, qty: 30.5, lastDate: '2026-12-01' }])
    expect(client.calls).toEqual([['rpc', 'shelf_movement_stats', { p_from: '2026-09-04' }]])
  })

  it('resizeZone / deleteZone ผ่าน rpc', async () => {
    const client = fakeClient({ data: null, error: null })
    const repo = createRepository(client)
    await repo.resizeZone('A', 10, 5)
    await repo.deleteZone('B')
    expect(client.calls).toEqual([
      ['rpc', 'resize_rack_zone', { p_code: 'A', p_cols: 10, p_levels: 5 }],
      ['rpc', 'delete_rack_zone', { p_code: 'B' }],
    ])
  })

  it('importShelf: บันทึกโซน → ช่อง → สินค้า', async () => {
    const client = fakeClient({ data: [{ code: 'A' }], error: null })
    const result = await createRepository(client).importShelf({
      zones: [{ code: 'A', name: '', cols: 8, levels: 4, gapAfter: [], sortOrder: 1, isNew: false }],
      cells: [{ zoneCode: 'A', col: 1, level: 1, label: 'x', color: null, removed: false }],
      placements: [{ productId: 'p1', zoneCode: 'A', col: 1, level: 1, qty: 2 }],
    })
    expect(result).toEqual({ saved: 1, error: null })
    expect(client.calls.filter(([m]) => ['from', 'rpc'].includes(m)).map(([m, t]) => `${m}:${t}`)).toEqual([
      'from:rack_zones',
      'rpc:resize_rack_zone',
      'from:rack_cells',
      'from:product_placements',
    ])
  })

  it('ตารางยังไม่ได้สร้าง: แจ้งให้รัน migration', async () => {
    const client = fakeClient({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.rack_zones'" } })
    expect((await createRepository(client).listShelfLayout()).error).toBe(ERROR_MESSAGE.SHELF_NOT_INSTALLED)
  })

  it('ฟังก์ชันสถิติยังไม่ได้สร้าง: แจ้งให้รัน migration เฟส 2', async () => {
    const client = fakeClient({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.shelf_movement_stats' } })
    expect((await createRepository(client).movementStats('2026-09-04')).error).toBe(ERROR_MESSAGE.SHELF_STATS_NOT_INSTALLED)
  })
})

describe('ไฟล์สำรองอัตโนมัติ', () => {
  it('รวมไฟล์ทุกชั้นจาก bucket backups ข้ามไฟล์ที่ไม่ใช่ไฟล์สำรอง แล้วเรียงรายเดือนก่อน', async () => {
    const byTier = {
      monthly: [{ name: '2026-12.json.gz', metadata: { size: 155058 } }],
      weekly: [{ name: '.emptyFolderPlaceholder' }],
      daily: [
        { name: '2026-12-07.json.gz', metadata: { size: 150000 } },
        { name: '2026-12-08.json.gz', metadata: { size: 155058 } },
      ],
    }
    const client = withStorage(fakeClient(), { list: (tier) => ({ data: byTier[tier], error: null }) })
    const from = client.storage.from
    // ผู้ใช้ที่ไม่เห็นทุน: bucket ราคาทุนคืนรายการว่าง
    client.storage.from = (bucket) => (bucket === 'cost-backups' ? { list: async () => ({ data: [], error: null }) } : from(bucket))
    const { files, error } = await createRepository(client).listBackupFiles()
    expect(error).toBeNull()
    expect(files.map((f) => f.path)).toEqual(['monthly/2026-12.json.gz', 'daily/2026-12-08.json.gz', 'daily/2026-12-07.json.gz'])
    expect(files[0]).toMatchObject({ tier: 'monthly', size: 155058 })
    expect(storageCalls(client).every(([, bucket]) => bucket === 'backups')).toBe(true)
  })

  it('ผู้ที่เห็นทุนได้ไฟล์ราคาทุนต่อท้าย และลิงก์ชี้ไป bucket ราคาทุน', async () => {
    const client = withStorage(fakeClient(), {
      list: (tier) => ({ data: tier === 'daily' ? [{ name: '2026-12-30.json.gz' }] : [], error: null }),
      createSignedUrl: { data: { signedUrl: 'https://x/c' }, error: null },
    })
    const { files } = await createRepository(client).listBackupFiles()
    expect(files.map((f) => [f.path, f.cost])).toEqual([
      ['daily/2026-12-30.json.gz', false],
      ['cost-daily/2026-12-30.json.gz', true],
    ])
    await createRepository(client).getBackupDownloadUrl('cost-daily/2026-12-30.json.gz')
    expect(storageCalls(client).at(-1).slice(1, 4)).toEqual(['cost-backups', 'createSignedUrl', 'daily/2026-12-30.json.gz'])
  })

  it('อ่านรายการไม่ได้ คืน error เป็นข้อความไทย', async () => {
    const client = withStorage(fakeClient(), { list: { data: null, error: { message: 'Failed to fetch' } } })
    const { files, error } = await createRepository(client).listBackupFiles()
    expect(files).toEqual([])
    expect(error).toBeTruthy()
  })

  it('ขอลิงก์ดาวน์โหลด 60 วินาที พร้อมชื่อไฟล์ที่บอกชั้นและวันที่', async () => {
    const client = withStorage(fakeClient(), { createSignedUrl: { data: { signedUrl: 'https://x/b' }, error: null } })
    expect(await createRepository(client).getBackupDownloadUrl('monthly/2026-12.json.gz')).toEqual({ url: 'https://x/b', error: null })
    expect(storageCalls(client)[0]).toEqual([
      'storage',
      'backups',
      'createSignedUrl',
      'monthly/2026-12.json.gz',
      60,
      { download: 'ttv-backup-monthly-2026-12.json.gz' },
    ])
  })
})
