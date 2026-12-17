import { describe, expect, it } from 'vitest'
import { COST_PLAN, COST_PLAN_VERSION, readCostPlanSeen, saveCostPlanSeen, shouldShowCostPlan } from './costPlan.js'

const memoryStorage = () => {
  const data = new Map()
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  }
}

describe('costPlan', () => {
  it('ยังไม่เคยติ๊ก = เด้ง ติ๊กไม่แสดงอีก = ไม่เด้งจนกว่าแผนจะเปลี่ยนเวอร์ชัน', () => {
    const storage = memoryStorage()
    expect(shouldShowCostPlan(readCostPlanSeen(storage))).toBe(true)
    saveCostPlanSeen(true, storage)
    expect(readCostPlanSeen(storage)).toBe(COST_PLAN_VERSION)
    expect(shouldShowCostPlan(readCostPlanSeen(storage))).toBe(false)
    saveCostPlanSeen(false, storage)
    expect(shouldShowCostPlan(readCostPlanSeen(storage))).toBe(true)
  })

  it('อ่าน storage ไม่ได้ = เด้ง', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readCostPlanSeen(broken)).toBe(0)
  })

  it('ทุกหัวข้อมีรายการและสถานะที่รู้จัก', () => {
    for (const section of COST_PLAN) {
      expect(['done', 'next', 'ask']).toContain(section.status)
      expect(section.items.length).toBeGreaterThan(0)
    }
  })
})
