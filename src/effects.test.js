import { expect, it } from 'vitest'

const sources = import.meta.glob('./**/*.{js,jsx}', { query: '?raw', import: 'default', eager: true })

// useEffect(() => x()) ส่งค่าของ x() ให้ React เป็น cleanup ถ้าไม่ใช่ฟังก์ชัน แอปจะพังทั้งหน้าตอนปิด component
it('useEffect ทุกจุดใช้ปีกกา ไม่คืนค่าโดยไม่ตั้งใจ', () => {
  const bad = Object.entries(sources)
    .filter(([file]) => !file.endsWith('.test.js'))
    .filter(([, code]) => /use(Layout|Insertion)?Effect\(\s*\(\)\s*=>\s*[^{\s]/.test(code))
    .map(([file]) => file)
  expect(Object.keys(sources).length).toBeGreaterThan(20)
  expect(bad).toEqual([])
})
