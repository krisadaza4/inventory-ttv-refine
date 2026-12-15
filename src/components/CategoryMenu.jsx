import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hasSubcategories, listSubcategories } from '../lib/subcategory.js'

// ชี้เมาส์ได้ (คอม) = เมนูย่อยเด้งออกข้าง ๆ / จอสัมผัส (มือถือ) = แตะแล้วกางลงมาในรายการ
const HOVER_QUERY = '(hover: hover) and (pointer: fine)'
const canHoverNow = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(HOVER_QUERY).matches)

// ปุ่มเลือกหมวดหมู่ + หมวดย่อย (สินค้าออนไลน์ / อะไหล่) ในปุ่มเดียว
// value = { category, subcategory } ('' = ทั้งหมด) onChange(category, subcategory)
// เมนูวาดไว้นอก .panel (portal) เพราะ .panel ตัดส่วนที่ล้นออก
export default function CategoryMenu({ products, categories, category, subcategory, onChange }) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(null)
  const [canHover, setCanHover] = useState(canHoverNow)
  const [pos, setPos] = useState(null)
  // ตำแหน่งเมนูย่อย: ขอบเมนูหลัก + แถวที่ชี้อยู่
  const [fly, setFly] = useState(null)
  const buttonRef = useRef(null)
  const menuRef = useRef(null)
  const flyRef = useRef(null)

  const label = !category ? 'ทุกหมวดหมู่' : subcategory ? `${category} › ${subcategory}` : category

  const close = (focusButton = false) => {
    setOpen(false)
    setExpanded(null)
    setFly(null)
    if (focusButton) buttonRef.current?.focus()
  }

  const choose = (nextCategory, nextSub = '') => {
    onChange(nextCategory, nextSub)
    close(true)
  }

  // ตำแหน่งเมนูใต้ปุ่ม (ไม่เกินขอบจอ)
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return
    const rect = buttonRef.current.getBoundingClientRect()
    const width = Math.max(rect.width, 220)
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    setPos({ top: rect.bottom + 4, left, width, maxHeight: window.innerHeight - rect.bottom - 16 })
  }, [open])

  // ปิดเมื่อแตะข้างนอก เลื่อนหน้า หรือเปลี่ยนขนาดจอ
  useEffect(() => {
    if (!open) return undefined
    const onPointer = (e) => {
      if (buttonRef.current?.contains(e.target) || menuRef.current?.contains(e.target) || flyRef.current?.contains(e.target)) return
      close()
    }
    const onScroll = (e) => {
      if (menuRef.current?.contains(e.target)) return
      close()
    }
    const onResize = () => close()
    document.addEventListener('pointerdown', onPointer)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  // เปิดเมนูแล้วโฟกัสรายการที่เลือกอยู่
  useEffect(() => {
    if (!open) return
    const current = menuRef.current?.querySelector('[aria-checked="true"]') ?? menuRef.current?.querySelector('[role="menuitemradio"], [role="menuitem"]')
    current?.focus()
  }, [open])

  // มือถือ: กางหมวดย่อยแล้วเลื่อนให้เห็นทั้งกลุ่ม
  useEffect(() => {
    if (!open || canHover || !expanded) return
    menuRef.current?.querySelector('.cat-group.open')?.scrollIntoView({ block: 'nearest' })
  }, [open, canHover, expanded])

  const toggle = () => {
    if (open) close()
    else {
      setCanHover(canHoverNow())
      setOpen(true)
    }
  }

  const openFlyout = (name, itemEl) => {
    setExpanded(name)
    if (canHover && itemEl && menuRef.current) {
      const menu = menuRef.current.getBoundingClientRect()
      setFly({ left: menu.left, right: menu.right, top: itemEl.getBoundingClientRect().top - 5 })
    }
  }

  // ลูกศรขึ้นลงเลื่อนระหว่างรายการ ขวา = เปิดเมนูย่อย ซ้าย = กลับ Esc = ปิด
  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      if (expanded && canHover && flyRef.current?.contains(document.activeElement)) {
        menuRef.current?.querySelector(`[data-cat="${CSS.escape(expanded)}"]`)?.focus()
        setExpanded(null)
      } else close(true)
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const scope = flyRef.current?.contains(document.activeElement) ? flyRef.current : menuRef.current
      const items = [...(scope?.querySelectorAll('[role^="menuitem"]') ?? [])]
      const i = items.indexOf(document.activeElement)
      const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]
      next?.focus()
      return
    }
    const cat = document.activeElement?.dataset?.cat
    if (e.key === 'ArrowRight' && cat && hasSubcategories(cat)) {
      e.preventDefault()
      openFlyout(cat, document.activeElement)
      requestAnimationFrame(() => (canHover ? flyRef.current : menuRef.current)?.querySelector('[data-sub]')?.focus())
      return
    }
    if (e.key === 'ArrowLeft' && expanded) {
      e.preventDefault()
      menuRef.current?.querySelector(`[data-cat="${CSS.escape(expanded)}"]`)?.focus()
      setExpanded(null)
    }
  }

  const subItems = (name) => (
    <>
      <button type="button" role="menuitemradio" aria-checked={category === name && !subcategory} data-sub="" className="cat-item" onClick={() => choose(name)}>
        {name}ทั้งหมด
      </button>
      {listSubcategories(products, name).map((s) => (
        <button
          key={s}
          type="button"
          role="menuitemradio"
          aria-checked={category === name && subcategory === s}
          data-sub={s}
          className="cat-item"
          onClick={() => choose(name, s)}
        >
          {s}
        </button>
      ))}
    </>
  )

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`cat-menu-btn${category ? ' active' : ''}`}
        aria-label={`กรองหมวดหมู่: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <span className="cat-menu-label">{label}</span>
        <span aria-hidden="true" className="cat-menu-caret">
          ▾
        </span>
      </button>
      {open &&
        pos &&
        createPortal(
          <div className="cat-menu-layer" onKeyDown={onKeyDown}>
            {/* มือถือ: แผ่นเลื่อนขึ้นจากด้านล่างจอ อยู่เหนือแถบเมนูล่าง แตะพื้นหลังเพื่อปิด */}
            {!canHover && <div className="cat-backdrop" aria-hidden="true" />}
            <div
              ref={menuRef}
              role="menu"
              aria-label="หมวดหมู่"
              className={canHover ? 'cat-menu' : 'cat-menu cat-sheet'}
              style={canHover ? { top: pos.top, left: pos.left, minWidth: pos.width, maxHeight: pos.maxHeight } : undefined}
              onMouseLeave={(e) => {
                if (canHover && !flyRef.current?.contains(e.relatedTarget)) setExpanded(null)
              }}
            >
              {!canHover && <div className="cat-sheet-head">เลือกหมวดหมู่</div>}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={!category}
                className="cat-item"
                onMouseEnter={() => canHover && setExpanded(null)}
                onClick={() => choose('')}
              >
                ทุกหมวดหมู่
              </button>
              {categories.map((c) => {
                const withSub = hasSubcategories(c)
                const isOpen = expanded === c
                if (!withSub) {
                  return (
                    <button
                      key={c}
                      type="button"
                      role="menuitemradio"
                      aria-checked={category === c}
                      data-cat={c}
                      className="cat-item"
                      onMouseEnter={() => canHover && setExpanded(null)}
                      onClick={() => choose(c)}
                    >
                      {c}
                    </button>
                  )
                }
                return (
                  <div key={c} className={`cat-group${isOpen ? ' open' : ''}`}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={isOpen}
                      data-cat={c}
                      className={`cat-item has-sub${category === c ? ' current' : ''}`}
                      onMouseEnter={(e) => canHover && openFlyout(c, e.currentTarget)}
                      onClick={(e) => {
                        // คอม: คลิกหมวดหลัก = ดูทั้งหมวด / มือถือ: แตะ = กางหมวดย่อย
                        if (canHover) choose(c)
                        else setExpanded(isOpen ? null : c)
                        e.currentTarget.blur?.()
                      }}
                    >
                      <span>{c}</span>
                      <span aria-hidden="true" className="cat-arrow">
                        {canHover ? '▸' : isOpen ? '▾' : '▸'}
                      </span>
                    </button>
                    {!canHover && isOpen && (
                      <div role="menu" aria-label={c} className="cat-inline">
                        {subItems(c)}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {canHover && expanded && fly && (
              <div
                ref={flyRef}
                role="menu"
                aria-label={expanded}
                className="cat-menu cat-fly"
                style={flyStyle(fly)}
                onMouseLeave={(e) => {
                  if (!menuRef.current?.contains(e.relatedTarget)) setExpanded(null)
                }}
              >
                {subItems(expanded)}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}

// เมนูย่อยชิดขวาของเมนูหลัก ไม่พอที่ด้านขวาให้ไปทางซ้าย
function flyStyle(fly) {
  const width = 220
  const left = fly.right + width + 8 > window.innerWidth ? Math.max(8, fly.left - width + 2) : fly.right - 2
  const top = Math.max(8, Math.min(fly.top, window.innerHeight - 340))
  return { top, left, width, maxHeight: window.innerHeight - top - 16 }
}
