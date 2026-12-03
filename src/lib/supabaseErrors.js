export const ERROR_MESSAGE = {
  INVALID_CREDENTIALS: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
  EMAIL_NOT_CONFIRMED: 'บัญชีนี้ยังไม่ได้ยืนยันอีเมล กรุณาติดต่อ Developer',
  SIGNUP_DISABLED: 'ระบบปิดการสมัครสมาชิก กรุณาติดต่อ Developer',
  USER_BANNED: 'บัญชีนี้ถูกระงับ กรุณาติดต่อ Developer',
  RATE_LIMIT: 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่',
  SESSION_EXPIRED: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่',
  NETWORK: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่',
  NO_PROFILE: 'บัญชีนี้ยังไม่ได้กำหนดบทบาท กรุณาติดต่อ Developer',
  INVALID_TYPE: 'ประเภทรายการไม่ถูกต้อง',
  EMPTY_BATCH: 'ไม่มีรายการที่จะบันทึก',
  TOO_MANY_ITEMS: 'บันทึกครั้งเดียวได้ไม่เกิน 200 รายการ',
  BATCH_ITEM_FAILED: 'บันทึกรายการไม่สำเร็จ',
  PDF_ISSUE_FORBIDDEN: 'เบิกออกจาก PDF ได้เฉพาะ Developer และ Store/QC',
  EMPTY_ORDERS: 'ไม่มีเลขคำสั่งซื้อ',
  DUPLICATE_ORDER: 'มีคำสั่งซื้อที่เบิกไปแล้ว กรุณาอ่านไฟล์ใหม่อีกครั้ง',
  BUNDLE_FORBIDDEN: 'จัดการชุดสินค้าได้เฉพาะ Developer และ Store/QC',
  BUNDLE_INVALID: 'ข้อมูลชุดสินค้าไม่ครบ',
  BUNDLE_DUPLICATE: 'รหัสชุดนี้มีอยู่แล้ว',
  PRODUCT_DELETE_FORBIDDEN: 'ลบสินค้าได้เฉพาะ Developer และ Store/QC',
  PRODUCT_DELETE_ACTIVE: 'ต้องปิดใช้งานก่อนจึงจะลบได้',
  PRODUCT_DELETE_IN_BUNDLE: 'สินค้าเป็นชิ้นส่วนของชุดสินค้า เอาออกจากชุดก่อน',
  PRODUCT_DELETE_EMPTY: 'ไม่ได้เลือกสินค้า',
  READ_ONLY_ROLE: 'บัญชีนี้ดูข้อมูลได้อย่างเดียว บันทึกรายการไม่ได้',
  ADJUST_ADMIN_ONLY: 'ปรับยอดได้เฉพาะ Developer และ Store/QC',
  WRITE_OFF_ADMIN_ONLY: 'ตัดจำหน่ายได้เฉพาะ Developer และ Store/QC',
  INVALID_QUANTITY: 'จำนวนไม่ถูกต้อง',
  FUTURE_DATE: 'วันที่ต้องไม่เป็นวันในอนาคต',
  ADJUST_NEEDS_NOTE: 'การปรับยอดต้องระบุหมายเหตุ',
  NEEDS_NOTE: 'กรุณาระบุเหตุผล',
  PRODUCT_NOT_FOUND: 'ไม่พบสินค้า',
  PRODUCT_INACTIVE: 'สินค้านี้ถูกปิดใช้งานแล้ว',
  INSUFFICIENT_STOCK: 'จำนวนคงเหลือไม่พอ',
  INSUFFICIENT_REPAIR: 'ยอดรอซ่อมไม่พอ',
  DUPLICATE_SKU: 'รหัสสินค้านี้มีอยู่แล้ว กรุณาใช้รหัสอื่น',
  DUPLICATE_BARCODE: 'บาร์โค้ดนี้มีอยู่แล้ว กรุณาตรวจสอบอีกครั้ง',
  DUPLICATE: 'ข้อมูลนี้มีอยู่แล้ว',
  INVALID_DATA: 'ข้อมูลไม่ถูกต้องตามกติกา กรุณาตรวจสอบอีกครั้ง',
  FORBIDDEN: 'ไม่มีสิทธิ์ทำรายการนี้',
  NOT_FOUND: 'ไม่พบรายการนี้ หรือไม่มีสิทธิ์แก้ไข',
  IMAGE_TOO_LARGE: 'ไฟล์รูปใหญ่เกินกำหนด',
  SHELF_NOT_INSTALLED: 'ยังไม่ได้ติดตั้งผังชั้นวางในฐานข้อมูล (รัน supabase/migration_shelf_map.sql)',
  SHELF_STATS_NOT_INSTALLED: 'ยังไม่ได้ติดตั้งสถิติการหยิบในฐานข้อมูล (รัน supabase/migration_shelf_3d.sql)',
  SHELF_FORBIDDEN: 'แก้ผังชั้นวางได้เฉพาะ Developer และ Store/QC',
  SHELF_CELL_INVALID: 'ไม่มีช่องนี้ในผัง',
  SHELF_CELL_REMOVED: 'ช่องนี้ถูกลบออกจากผังอยู่ คืนช่องก่อน',
  SHELF_CELL_NOT_EMPTY: 'ช่องนี้ยังมีสินค้าอยู่ เอาสินค้าออกก่อนลบช่อง',
  SHELF_RESIZE_BLOCKED: 'มีสินค้าอยู่ในคอลัมน์หรือชั้นที่จะตัดออก ย้ายสินค้าก่อน',
  SHELF_ZONE_NOT_EMPTY: 'โซนนี้ยังมีสินค้าอยู่ ย้ายสินค้าออกก่อนลบโซน',
  SHELF_SIZE_INVALID: 'จำนวนคอลัมน์ต้องอยู่ระหว่าง 1-60 และชั้น 1-12',
  DUPLICATE_PLACEMENT: 'สินค้านี้อยู่ในช่องนั้นแล้ว',
  DUPLICATE_ZONE: 'มีโซนรหัสนี้อยู่แล้ว',
  UNKNOWN: 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง',
}

// hint จาก record_movement (supabase/schema.sql) -> ข้อความสำรองถ้าฐานข้อมูลไม่ส่งข้อความมา
const BY_HINT = {
  no_profile: ERROR_MESSAGE.NO_PROFILE,
  read_only_role: ERROR_MESSAGE.READ_ONLY_ROLE,
  empty_batch: ERROR_MESSAGE.EMPTY_BATCH,
  too_many_items: ERROR_MESSAGE.TOO_MANY_ITEMS,
  batch_item_failed: ERROR_MESSAGE.BATCH_ITEM_FAILED,
  pdf_issue_forbidden: ERROR_MESSAGE.PDF_ISSUE_FORBIDDEN,
  empty_orders: ERROR_MESSAGE.EMPTY_ORDERS,
  duplicate_order: ERROR_MESSAGE.DUPLICATE_ORDER,
  bundle_forbidden: ERROR_MESSAGE.BUNDLE_FORBIDDEN,
  bundle_invalid: ERROR_MESSAGE.BUNDLE_INVALID,
  bundle_duplicate: ERROR_MESSAGE.BUNDLE_DUPLICATE,
  product_delete_forbidden: ERROR_MESSAGE.PRODUCT_DELETE_FORBIDDEN,
  product_delete_active: ERROR_MESSAGE.PRODUCT_DELETE_ACTIVE,
  product_delete_in_bundle: ERROR_MESSAGE.PRODUCT_DELETE_IN_BUNDLE,
  product_delete_empty: ERROR_MESSAGE.PRODUCT_DELETE_EMPTY,
  shelf_forbidden: ERROR_MESSAGE.SHELF_FORBIDDEN,
  shelf_cell_invalid: ERROR_MESSAGE.SHELF_CELL_INVALID,
  shelf_cell_removed: ERROR_MESSAGE.SHELF_CELL_REMOVED,
  shelf_cell_not_empty: ERROR_MESSAGE.SHELF_CELL_NOT_EMPTY,
  shelf_resize_blocked: ERROR_MESSAGE.SHELF_RESIZE_BLOCKED,
  shelf_zone_not_empty: ERROR_MESSAGE.SHELF_ZONE_NOT_EMPTY,
  shelf_size_invalid: ERROR_MESSAGE.SHELF_SIZE_INVALID,
  invalid_type: ERROR_MESSAGE.INVALID_TYPE,
  adjust_admin_only: ERROR_MESSAGE.ADJUST_ADMIN_ONLY,
  write_off_admin_only: ERROR_MESSAGE.WRITE_OFF_ADMIN_ONLY,
  invalid_quantity: ERROR_MESSAGE.INVALID_QUANTITY,
  future_date: ERROR_MESSAGE.FUTURE_DATE,
  adjust_needs_note: ERROR_MESSAGE.ADJUST_NEEDS_NOTE,
  needs_note: ERROR_MESSAGE.NEEDS_NOTE,
  product_not_found: ERROR_MESSAGE.PRODUCT_NOT_FOUND,
  product_inactive: ERROR_MESSAGE.PRODUCT_INACTIVE,
  insufficient_stock: ERROR_MESSAGE.INSUFFICIENT_STOCK,
  insufficient_repair: ERROR_MESSAGE.INSUFFICIENT_REPAIR,
}

// code จาก Supabase Auth และ Postgres/PostgREST -> ข้อความไทย
const BY_CODE = {
  invalid_credentials: ERROR_MESSAGE.INVALID_CREDENTIALS,
  email_not_confirmed: ERROR_MESSAGE.EMAIL_NOT_CONFIRMED,
  signup_disabled: ERROR_MESSAGE.SIGNUP_DISABLED,
  user_banned: ERROR_MESSAGE.USER_BANNED,
  over_request_rate_limit: ERROR_MESSAGE.RATE_LIMIT,
  session_expired: ERROR_MESSAGE.SESSION_EXPIRED,
  session_not_found: ERROR_MESSAGE.SESSION_EXPIRED,
  refresh_token_not_found: ERROR_MESSAGE.SESSION_EXPIRED,
  refresh_token_already_used: ERROR_MESSAGE.SESSION_EXPIRED,
  PGRST301: ERROR_MESSAGE.SESSION_EXPIRED, // JWT หมดอายุ/ไม่ถูกต้อง
  PGRST116: ERROR_MESSAGE.NOT_FOUND, // .single() ไม่พบแถว (รวมกรณี RLS กรองออก)
  23514: ERROR_MESSAGE.INVALID_DATA, // check_violation
  23502: ERROR_MESSAGE.INVALID_DATA, // not_null_violation
  '22P02': ERROR_MESSAGE.INVALID_DATA, // invalid_text_representation
  22007: ERROR_MESSAGE.INVALID_DATA, // invalid_datetime_format
  22008: ERROR_MESSAGE.INVALID_DATA, // datetime_field_overflow
  42501: ERROR_MESSAGE.FORBIDDEN, // insufficient_privilege / ผิดนโยบาย RLS
  PGRST205: ERROR_MESSAGE.SHELF_NOT_INSTALLED, // ไม่พบตาราง (ตารางเดียวที่อาจยังไม่ได้สร้างคือผังชั้นวาง)
  '42P01': ERROR_MESSAGE.SHELF_NOT_INSTALLED, // undefined_table
  PGRST202: ERROR_MESSAGE.SHELF_STATS_NOT_INSTALLED, // ไม่พบฟังก์ชัน (ตัวเดียวที่อาจยังไม่ได้สร้างคือ shelf_movement_stats)
}

// unique_violation: แยกจากชื่อ constraint ใน schema.sql
function duplicateMessage(error) {
  const text = `${error.message ?? ''} ${error.details ?? ''}`
  if (text.includes('products_sku_unique')) return ERROR_MESSAGE.DUPLICATE_SKU
  if (text.includes('products_barcode_unique')) return ERROR_MESSAGE.DUPLICATE_BARCODE
  if (text.includes('online_issued_orders_pkey')) return ERROR_MESSAGE.DUPLICATE_ORDER
  if (text.includes('product_bundles_pkey')) return ERROR_MESSAGE.BUNDLE_DUPLICATE
  if (text.includes('product_placements_unique')) return ERROR_MESSAGE.DUPLICATE_PLACEMENT
  if (text.includes('rack_zones_pkey')) return ERROR_MESSAGE.DUPLICATE_ZONE
  return ERROR_MESSAGE.DUPLICATE
}

// fetch ล้มไม่มี code ให้ตรวจ ต้องดูจากชื่อและข้อความ
const NETWORK_MESSAGE = /failed to fetch|fetch failed|networkerror|network request failed|load failed/i

function isNetworkError(error) {
  if (error.name === 'AuthRetryableFetchError') return true
  return NETWORK_MESSAGE.test(error.message ?? '')
}

// แปลงข้อผิดพลาดจาก Supabase เป็นข้อความไทย ไม่มีข้อผิดพลาดคืน null
export function toThaiError(error) {
  if (!error) return null
  // ตรวจ hint ก่อน code เพราะ no_profile/adjust_admin_only ใช้ code 42501 เหมือนกัน
  // ข้อความจาก record_movement เป็นภาษาไทยอยู่แล้ว และบางข้อมีตัวเลขคงเหลือ
  // ข้อความเก่าในฐานข้อมูลมีคำว่า "คลังใหญ่" จากสมัยมีคลังย่อย ตัดออกให้เหลือคำว่า คงเหลือไม่พอ
  if (error.hint && BY_HINT[error.hint]) return (error.message || BY_HINT[error.hint]).replace('คลังใหญ่คงเหลือไม่พอ', 'คงเหลือไม่พอ')
  if (error.code === '23505') return duplicateMessage(error)
  if (error.code && BY_CODE[error.code]) return BY_CODE[error.code]
  if (error.status === 429) return ERROR_MESSAGE.RATE_LIMIT
  // Supabase Storage ใช้ statusCode เป็นข้อความ เช่น '403' เมื่อผิดนโยบาย
  if (String(error.statusCode) === '403' || error.status === 403) return ERROR_MESSAGE.FORBIDDEN
  if (String(error.statusCode) === '413') return ERROR_MESSAGE.IMAGE_TOO_LARGE
  if (isNetworkError(error)) return ERROR_MESSAGE.NETWORK
  return ERROR_MESSAGE.UNKNOWN
}
