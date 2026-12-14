import { useEffect, useState } from 'react'
import {
  NAME_MAX,
  PASSWORD_MIN,
  RULE_ERROR,
  assignableRoles,
  canEditTarget,
  checkCreate,
  checkUpdate,
} from '../../supabase/functions/manage-users/rules.js'
import { formatThaiDateTime } from '../lib/dateFormat.js'
import { PAGE } from '../lib/menu.js'
import { ROLE_LABEL } from '../lib/roles.js'
import { buildChanges, describeLog, randomPassword } from '../lib/userAdmin.js'
import PageHead from './PageHead.jsx'
import ProductDialog from './ProductDialog.jsx'

const roleName = (role) => (role ? ROLE_LABEL[role] ?? role : 'ยังไม่กำหนด')

// หน้าจัดการผู้ใช้ (admin / กรรมการผู้จัดการ): รายชื่อบัญชี เพิ่ม แก้ไข ระงับ และประวัติการแก้
// สิทธิ์จริงตรวจที่ Edge Function manage-users หน้านี้แค่ซ่อนปุ่มที่ทำไม่ได้
export default function UsersPage({ profile, userId, repository }) {
  const [users, setUsers] = useState([])
  const [log, setLog] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // null = ปิด, { mode: 'create' } หรือ { mode: 'edit', user }
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    let active = true
    repository.listUsers().then(({ users: list, log: entries, error }) => {
      if (!active) return
      setLoadError(error)
      if (!error) {
        setUsers(list)
        setLog(entries)
      }
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [repository, attempt])

  const reload = () => {
    setLoading(true)
    setAttempt((n) => n + 1)
  }

  const handleSaved = (message) => {
    setEditing(null)
    setNotice(message)
    reload()
  }

  const sorted = [...users].sort(
    (a, b) => (a.role ?? '').localeCompare(b.role ?? '') || (a.displayName ?? a.email).localeCompare(b.displayName ?? b.email),
  )

  return (
    <>
      <PageHead
        page={PAGE.USERS}
        actions={
          <div className="head-actions">
            <button type="button" className="btn" onClick={reload} disabled={loading}>
              รีเฟรช
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setNotice(null)
                setEditing({ mode: 'create' })
              }}
            >
              + เพิ่มผู้ใช้
            </button>
          </div>
        }
      />

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {loadError && (
        <p className="alert" role="alert">
          โหลดรายชื่อผู้ใช้ไม่สำเร็จ: {loadError}{' '}
          <button type="button" className="btn sm" onClick={reload}>
            ลองใหม่
          </button>
        </p>
      )}

      <div className="panel">
        <div className="panel-head">บัญชีผู้ใช้ {!loading && <span className="dim">({users.length} บัญชี)</span>}</div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ชื่อ</th>
                <th>อีเมล (ใช้เข้าสู่ระบบ)</th>
                <th>บทบาท</th>
                <th>สถานะ</th>
                <th>เข้าใช้ล่าสุด</th>
                <th aria-label="แก้ไข" />
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    กำลังโหลด…
                  </td>
                </tr>
              )}
              {sorted.map((u) => {
                const editable = canEditTarget(profile.role, u.role)
                return (
                  <tr key={u.id}>
                    <td>
                      {u.displayName ?? <span className="dim">—</span>}
                      {u.id === userId && <span className="dim"> (คุณ)</span>}
                    </td>
                    <td className="mono">{u.email}</td>
                    <td>{roleName(u.role)}</td>
                    <td>
                      {u.banned ? <span className="badge out">ระงับ</span> : <span className="badge ok">ใช้งาน</span>}
                    </td>
                    <td className="dim">{u.lastSignInAt ? formatThaiDateTime(u.lastSignInAt) : 'ยังไม่เคย'}</td>
                    <td>
                      {editable ? (
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => {
                            setNotice(null)
                            setEditing({ mode: 'edit', user: u })
                          }}
                        >
                          แก้ไข
                        </button>
                      ) : (
                        <span className="dim" title={RULE_ERROR.ADMIN_TARGET}>
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">ประวัติการจัดการผู้ใช้ (100 รายการล่าสุด)</div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>เวลา</th>
                <th>ผู้ทำ</th>
                <th>บัญชี</th>
                <th>รายการ</th>
              </tr>
            </thead>
            <tbody>
              {!loading && log.length === 0 && (
                <tr>
                  <td colSpan={4} className="empty">
                    ยังไม่มีประวัติ
                  </td>
                </tr>
              )}
              {log.map((entry) => (
                <tr key={entry.id}>
                  <td className="dim">{formatThaiDateTime(entry.createdAt)}</td>
                  <td>{entry.actor}</td>
                  <td>{entry.target}</td>
                  <td>{describeLog(entry, ROLE_LABEL)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <UserFormDialog
          key={editing.user?.id ?? 'new'}
          mode={editing.mode}
          user={editing.user}
          actor={{ id: userId, role: profile.role }}
          repository={repository}
          onSaved={handleSaved}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

const EMPTY_FORM = { displayName: '', email: '', role: 'staff', password: '', banned: false }

function UserFormDialog({ mode, user, actor, repository, onSaved, onClose }) {
  const creating = mode === 'create'
  const self = !creating && user.id === actor.id
  const [form, setForm] = useState(() =>
    creating
      ? { ...EMPTY_FORM, password: randomPassword() }
      : {
          displayName: user.displayName ?? '',
          email: user.email,
          role: user.role ?? 'staff',
          password: '',
          banned: user.banned,
        },
  )
  const [actorPassword, setActorPassword] = useState('')
  const [showPassword, setShowPassword] = useState(creating)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value
    setForm((current) => ({ ...current, [key]: value }))
  }

  const roles = assignableRoles(actor.role)
  // บัญชีเก่าที่ยังไม่มีบทบาท หรือบทบาทที่เลือกให้ไม่ได้ ยังแสดงค่าเดิมไว้
  const roleOptions = roles.includes(form.role) ? roles : [form.role, ...roles]

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    const changes = creating ? null : buildChanges(user, form)
    const problem = creating
      ? checkCreate(actor.role, form)
      : checkUpdate(actor, { id: user.id, role: user.role }, changes)
    if (problem) {
      setError(problem)
      return
    }
    if (!actorPassword) {
      setError('กรุณาใส่รหัสผ่านของคุณเพื่อยืนยัน')
      return
    }
    setBusy(true)
    const { error: saveError } = creating
      ? await repository.createUser(
          { email: form.email, password: form.password, displayName: form.displayName, role: form.role },
          actorPassword,
        )
      : await repository.updateUser(user.id, changes, actorPassword)
    setBusy(false)
    if (saveError) {
      setError(saveError)
      return
    }
    const name = form.displayName.trim() || form.email
    onSaved(
      creating
        ? `สร้างบัญชี ${name} แล้ว แจ้งอีเมลและรหัสผ่านให้เจ้าของบัญชี (รหัสผ่านไม่ถูกเก็บไว้ในประวัติ)`
        : `บันทึกบัญชี ${name} แล้ว`,
    )
  }

  const title = creating ? 'เพิ่มผู้ใช้ใหม่' : `แก้ไขบัญชี ${user.displayName ?? user.email}`

  return (
    <ProductDialog open label={title} onRequestClose={busy ? () => {} : onClose}>
      <form className="panel" onSubmit={handleSubmit} noValidate>
        <div className="panel-head">{title}</div>
        {error && (
          <p className="alert form-alert" role="alert">
            {error}
          </p>
        )}
        <div className="panel-body form-grid compact">
          <div className="form-row">
            <label className="req" htmlFor="user-name">
              ชื่อที่แสดง
            </label>
            <div>
              <input id="user-name" maxLength={NAME_MAX} value={form.displayName} onChange={set('displayName')} />
            </div>
          </div>

          <div className="form-row">
            <label className="req" htmlFor="user-email">
              อีเมล
            </label>
            <div>
              <input id="user-email" type="email" autoComplete="off" value={form.email} onChange={set('email')} />
              <div className="hint">ใช้เข้าสู่ระบบ เปลี่ยนแล้วมีผลทันที ไม่ต้องยืนยันทางอีเมล</div>
            </div>
          </div>

          <div className="form-row">
            <label className="req" htmlFor="user-role">
              บทบาท
            </label>
            <div>
              <select id="user-role" value={form.role} onChange={set('role')} disabled={self}>
                {roleOptions.map((r) => (
                  <option key={r} value={r}>
                    {roleName(r)}
                  </option>
                ))}
              </select>
              {self && <div className="hint">เปลี่ยนบทบาทของตัวเองไม่ได้</div>}
            </div>
          </div>

          <div className="form-row">
            <label className={creating ? 'req' : undefined} htmlFor="user-password">
              {creating ? 'รหัสผ่านเริ่มต้น' : 'รหัสผ่านใหม่'}
            </label>
            <div>
              <input
                id="user-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={form.password}
                placeholder={creating ? undefined : 'เว้นว่าง = ไม่เปลี่ยน'}
                onChange={set('password')}
              />
              <div className="hint">
                อย่างน้อย {PASSWORD_MIN} ตัวอักษร{' '}
                <button type="button" className="btn sm" onClick={() => setShowPassword((v) => !v)}>
                  {showPassword ? 'ซ่อน' : 'แสดง'}
                </button>{' '}
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    setForm((current) => ({ ...current, password: randomPassword() }))
                    setShowPassword(true)
                  }}
                >
                  สุ่มใหม่
                </button>
              </div>
            </div>
          </div>

          {!creating && (
            <div className="form-row">
              <span className="label">สถานะ</span>
              <div className="plain">
                <label>
                  <input type="checkbox" checked={form.banned} onChange={set('banned')} disabled={self} /> ระงับบัญชีนี้
                </label>
                <div className="hint">
                  {self ? 'ระงับบัญชีตัวเองไม่ได้' : 'บัญชีที่ระงับเข้าสู่ระบบไม่ได้ และหมดสิทธิ์ดูข้อมูลทันที'}
                </div>
              </div>
            </div>
          )}

          <div className="form-row">
            <label className="req" htmlFor="actor-password">
              รหัสผ่านของคุณ
            </label>
            <div>
              <input
                id="actor-password"
                type="password"
                autoComplete="current-password"
                value={actorPassword}
                onChange={(e) => setActorPassword(e.target.value)}
              />
              <div className="hint">ยืนยันว่าเป็นคุณจริงก่อนบันทึกทุกครั้ง</div>
            </div>
          </div>
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-cancel" onClick={onClose} disabled={busy}>
            ยกเลิก
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'กำลังบันทึก…' : creating ? 'สร้างบัญชี' : 'บันทึก'}
          </button>
        </div>
      </form>
    </ProductDialog>
  )
}
