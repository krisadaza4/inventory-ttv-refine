import { ROLE_LABEL } from '../lib/roles.js'
import { THEME } from '../lib/theme.js'

// คู่มือการใช้งาน (public/manual.html เปิดได้โดยไม่ต้องเข้าสู่ระบบ)
export const MANUAL_URL = '/manual.html'

export const APP_NAME = 'Inventory TTV'
export const APP_SUBTITLE = 'ระบบบริหารสต็อกสินค้า'
// เลขเวอร์ชันจาก package.json (vite.config.js ฝังให้ตอน build)
export const APP_RELEASE = __APP_RELEASE__

// ปุ่มสลับธีมบอกสิ่งที่จะเกิดเมื่อกด (☀️ = เปลี่ยนเป็นโหมดสว่าง / 🌙 = เปลี่ยนเป็นโหมดมืด) มือถือเหลือแค่ไอคอน
export function ThemeToggle({ theme, onToggle }) {
  const label = theme === THEME.DARK ? 'โหมดสว่าง' : 'โหมดมืด'
  return (
    <button type="button" className="tb-btn tb-theme" onClick={onToggle} title={label} aria-label={label}>
      <span className="tb-icon" aria-hidden="true">
        {theme === THEME.DARK ? '☀️' : '🌙'}
      </span>{' '}
      <span className="tb-text">{label}</span>
    </button>
  )
}

// ไอคอนออกจากระบบ (ประตู + ลูกศรออก)
function LogoutIcon() {
  return (
    <svg className="tb-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  )
}

// โลโก้: ยังไม่ตั้ง = กล่องสี admin กดเพื่อเลือกไฟล์รูปใหม่ได้
function Logo({ url, canChange, busy, onPick }) {
  const mark = url ? <img className="logo" src={url} alt="" /> : <span className="logo" aria-hidden="true" />
  if (!canChange) return mark
  return (
    <label className={busy ? 'logo-pick busy' : 'logo-pick'} title="คลิกเพื่อเปลี่ยนโลโก้">
      {mark}
      <span className="sr-only">เปลี่ยนโลโก้</span>
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPick(file)
        }}
      />
    </label>
  )
}

export default function TitleBar({ profile, theme, onToggleTheme, signingOut, onSignOut, onHome, onWhatsNew, logo = {} }) {
  return (
    <header className="titlebar">
      <div className="brand">
        <Logo {...logo} />
        {onHome ? (
          <button type="button" className="brand-text brand-home" onClick={onHome} title="กลับหน้าแรก (สินค้าคงคลัง)">
            <span className="brand-name">
              {APP_NAME} <small>{APP_SUBTITLE}</small>
            </span>
            <span className="app-version">v{APP_RELEASE}</span>
          </button>
        ) : (
          <span className="brand-text">
            <span className="brand-name">
              {APP_NAME} <small>{APP_SUBTITLE}</small>
            </span>
            <span className="app-version">v{APP_RELEASE}</span>
          </span>
        )}
      </div>
      <div className="who">
        {profile.displayName}
        <small>{ROLE_LABEL[profile.role] ?? profile.role}</small>
      </div>
      {onHome && (
        <button type="button" className="tb-btn tb-home" onClick={onHome} title="กลับหน้าแรก (สินค้าคงคลัง)">
          <span aria-hidden="true">⌂</span> <span className="tb-text">หน้าแรก</span>
        </button>
      )}
      {onWhatsNew && (
        <button type="button" className="tb-btn tb-whatsnew" onClick={onWhatsNew} title="สิ่งที่เปลี่ยนในแต่ละเวอร์ชัน">
          <span aria-hidden="true">✦</span> <span className="tb-text">มีอะไรใหม่</span>
        </button>
      )}
      <a className="tb-btn tb-manual" href={MANUAL_URL} target="_blank" rel="noopener" title="คู่มือการใช้งาน (เปิดแท็บใหม่)">
        <span aria-hidden="true">📘</span> <span className="tb-text">คู่มือ</span>
      </a>
      <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      <button
        type="button"
        className="tb-btn tb-signout"
        onClick={onSignOut}
        disabled={signingOut}
        title="ออกจากระบบ"
        aria-label={signingOut ? 'กำลังออกจากระบบ' : 'ออกจากระบบ'}
      >
        <LogoutIcon /> <span className="tb-text">{signingOut ? 'กำลังออก…' : 'ออกจากระบบ'}</span>
      </button>
    </header>
  )
}
