// หมวดย่อยของหมวด "สินค้าออนไลน์" และ "อะไหล่" (อะไหล่ใช้ชุดเดียวกัน แยกตามประเภทเครื่องที่ใช้)
// ฐานข้อมูลเก็บใน products.subcategory ('' = ไม่ระบุ) ดู supabase/migration_subcategory.sql
export const SUBCATEGORIES = ['เตากล่อง', 'เตาปิ้งย่าง', 'เครื่องใช้ไฟฟ้า', 'เตาKB', 'ปั้มสูบน้ำมัน', 'อุปกรณ์แก๊ส', 'เฟอร์นิเจอร์']

export const CATEGORIES_WITH_SUB = ['สินค้าออนไลน์', 'อะไหล่']

export const hasSubcategories = (category) => CATEGORIES_WITH_SUB.includes(String(category ?? '').trim())

// ตัวเลือกหมวดย่อยของหมวดนี้: ชุดมาตรฐาน + ค่าอื่นที่มีอยู่ในสินค้าของหมวดนั้น
export function listSubcategories(products, category) {
  if (!hasSubcategories(category)) return []
  const extra = products
    .filter((p) => p.category === category && p.subcategory && !SUBCATEGORIES.includes(p.subcategory))
    .map((p) => p.subcategory)
  return [...SUBCATEGORIES, ...[...new Set(extra)].sort((a, b) => a.localeCompare(b, 'th'))]
}

// ข้อความหมวดหมู่สำหรับแสดง เช่น "อะไหล่ › เตากล่อง"
export function categoryLabel(product) {
  return product.subcategory ? `${product.category} › ${product.subcategory}` : product.category
}
