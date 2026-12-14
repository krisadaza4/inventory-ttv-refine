import { useEffect, useState } from 'react'
import { ERROR_MESSAGE, toThaiError } from '../lib/supabaseErrors.js'
import {
  clearEmail,
  failsLeft,
  formatRemaining,
  loadState,
  lockRemainingMs,
  recordFailure,
  saveState,
} from '../lib/loginLockout.js'

const EMPTY_FIELDS = 'กรุณากรอกอีเมลและรหัสผ่าน'

// ไม่มีลิงก์สมัครสมาชิก (Developer สร้างบัญชีให้) เข้าสู่ระบบสำเร็จแล้ว App รู้เองจาก onAuthStateChange
// notice = ข้อความแจ้งก่อนเข้าสู่ระบบ (เช่น ครบเวลาต้องเข้าสู่ระบบใหม่)
// รหัสผ่านผิดครบ 3 ครั้ง (ต่ออีเมล) ล็อก 5 นาที ดู lib/loginLockout.js
export default function LoginForm({ auth, notice }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [lockState, setLockState] = useState(() => loadState())
  const [now, setNow] = useState(() => Date.now())

  const remaining = lockRemainingMs(lockState, email, now)
  const locked = remaining > 0

  // นับถอยหลังทุกวินาทีระหว่างล็อก
  useEffect(() => {
    if (!locked) return undefined
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [locked])

  const updateLock = (next) => {
    setLockState(next)
    saveState(next)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const at = Date.now()
    setNow(at)
    if (lockRemainingMs(lockState, email, at) > 0) return
    if (!email.trim() || !password) {
      setError(EMPTY_FIELDS)
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const { error: authError } = await auth.signInWithPassword({ email: email.trim(), password })
      const message = toThaiError(authError)
      if (!authError) {
        updateLock(clearEmail(lockState, email))
      } else if (message === ERROR_MESSAGE.INVALID_CREDENTIALS) {
        const next = recordFailure(lockState, email, Date.now())
        updateLock(next)
        setNow(Date.now())
        const left = failsLeft(next, email)
        setPassword('')
        setError(lockRemainingMs(next, email, Date.now()) > 0 ? null : `${message} (ลองได้อีก ${left} ครั้ง)`)
      } else {
        setError(message)
      }
    } catch (thrown) {
      setError(toThaiError(thrown))
    }
    setSubmitting(false)
  }

  return (
    <form className="panel" onSubmit={handleSubmit} noValidate>
      <div className="panel-head">เข้าสู่ระบบ</div>
      <div className="panel-body">
        {notice && !error && !locked && (
          <p className="notice login-notice" role="status">
            {notice}
          </p>
        )}
        {locked ? (
          <p className="alert" role="alert">
            กรอกรหัสผ่านผิด 3 ครั้ง กรุณารอ {formatRemaining(remaining)} นาที แล้วลองใหม่
            <br />
            ถ้าลืมรหัสผ่าน ติดต่อ Developer หรือกรรมการผู้จัดการให้ตั้งรหัสใหม่
          </p>
        ) : (
          error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )
        )}

        <label className="field">
          <span>อีเมล</span>
          <input
            type="email"
            autoComplete="username"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <label className="field">
          <span>รหัสผ่าน</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={locked}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        <button type="submit" className="btn primary" disabled={submitting || locked}>
          {locked ? `รอ ${formatRemaining(remaining)}` : submitting ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
        </button>
        <p className="gate-note">บัญชีผู้ใช้สร้างโดย Developer เท่านั้น</p>
      </div>
    </form>
  )
}
