import { useEffect, useState } from 'react'
import { getMenu, getMobileMenu } from '../lib/menu.js'

function NavButton({ item, on, onClick, full = false }) {
  return (
    <button
      type="button"
      className={on ? 'nav-item on' : 'nav-item'}
      data-page={item.page}
      aria-current={on ? 'page' : undefined}
      title={item.label}
      onClick={onClick}
    >
      <span className="nav-icon" aria-hidden="true">
        {item.icon}
      </span>
      {full ? (
        <span className="more-label">{item.label}</span>
      ) : (
        <>
          <span className="nav-label">{item.label}</span>
          <span className="nav-short">{item.short}</span>
        </>
      )}
    </button>
  )
}

// เมนูซ้ายแสดงตามบทบาท (คอมพิวเตอร์)
// มือถือ: แถบล่างไม่เกิน 5 ปุ่ม เมนูที่เกินรวมไว้ในปุ่ม ⋯ เพิ่มเติม (กดแล้วเปิดแผ่นเมนูจากด้านล่าง)
export default function Sidebar({ role, page, onChange }) {
  const [moreOpen, setMoreOpen] = useState(false)
  const mobile = getMobileMenu(role)
  const inMore = mobile.more.some((item) => item.page === page)

  useEffect(() => {
    if (!moreOpen) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setMoreOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moreOpen])

  const go = (target) => {
    setMoreOpen(false)
    onChange(target)
  }

  return (
    <nav className="sidebar" aria-label="เมนูหลัก">
      {getMenu(role).map((group) => (
        <div key={group.label} className="nav-group" role="group" aria-label={group.label}>
          <div className="nav-group-label" aria-hidden="true">
            {group.label}
          </div>
          {group.items.map((item) => (
            <NavButton key={item.page} item={item} on={item.page === page} onClick={() => go(item.page)} />
          ))}
        </div>
      ))}

      <div className="nav-mobile">
        {mobile.primary.map((item) => (
          <NavButton key={item.page} item={item} on={item.page === page} onClick={() => go(item.page)} />
        ))}
        {mobile.more.length > 0 && (
          <button
            type="button"
            className={inMore || moreOpen ? 'nav-item nav-more on' : 'nav-item nav-more'}
            data-page="more"
            aria-haspopup="true"
            aria-expanded={moreOpen}
            title="เมนูเพิ่มเติม"
            onClick={() => setMoreOpen((open) => !open)}
          >
            <span className="nav-icon" aria-hidden="true">
              ⋯
            </span>
            <span className="nav-short">เพิ่มเติม</span>
          </button>
        )}
      </div>

      {moreOpen && (
        <div className="more-sheet-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="more-sheet" role="dialog" aria-label="เมนูเพิ่มเติม" onClick={(e) => e.stopPropagation()}>
            <div className="more-sheet-head">
              <span>เมนูเพิ่มเติม</span>
              <button type="button" className="btn sm" aria-label="ปิดเมนูเพิ่มเติม" onClick={() => setMoreOpen(false)}>
                ✕
              </button>
            </div>
            <div className="more-sheet-grid">
              {mobile.more.map((item) => (
                <NavButton key={item.page} item={item} on={item.page === page} onClick={() => go(item.page)} full />
              ))}
            </div>
          </div>
        </div>
      )}
    </nav>
  )
}
