// คำค้นสินค้า: ไม่สนตัวพิมพ์เล็กใหญ่ ช่องว่างซ้ำ และเครื่องหมาย - (พิมพ์ AP001 เจอ AP-001)
export const searchKey = (text) =>
  String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '')
    .replace(/\s+/g, ' ')

// ช่องใดช่องหนึ่งมีคำค้น (คำค้นว่าง = ตรงทั้งหมด)
export function matchesSearch(fields, query) {
  const key = searchKey(query)
  if (!key) return true
  return fields.some((field) => searchKey(field).includes(key))
}
