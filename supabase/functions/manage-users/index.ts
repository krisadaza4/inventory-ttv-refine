// Edge Function: จัดการผู้ใช้จากหน้า "จัดการผู้ใช้" ในแอป (admin / manager)
// deploy แบบ verify_jwt = false แล้วตรวจ token เองด้วย auth.getUser (ให้ตอบ CORS preflight ได้)
// service role key อยู่ฝั่งนี้เท่านั้น หน้าเว็บไม่มีทางได้ไป
//
// POST body: { action: 'list' }
//            { action: 'create', actorPassword, email, password, displayName, role }
//            { action: 'update', actorPassword, userId, changes: { displayName?, role?, email?, password?, banned? } }
// ทุกการเขียนต้องส่งรหัสผ่านของคนที่สั่ง (actorPassword) มายืนยันซ้ำ
import { createClient } from 'npm:@supabase/supabase-js@2'
import { BAN_DURATION, canManageUsers, checkCreate, checkUpdate, normalizeEmail } from './rules.js'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const fail = (status: number, error: string) => reply(status, { error })

const URL = Deno.env.get('SUPABASE_URL')!
const admin = createClient(URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

// ข้อผิดพลาดจาก Supabase Auth -> ข้อความไทย
function authError(error: { code?: string; message?: string } | null): string {
  const code = error?.code ?? ''
  if (code === 'email_exists' || /already (been )?registered/i.test(error?.message ?? '')) return 'อีเมลนี้มีผู้ใช้แล้ว'
  if (code === 'weak_password') return 'รหัสผ่านง่ายเกินไป'
  if (code === 'user_not_found') return 'ไม่พบผู้ใช้'
  return 'ทำรายการไม่สำเร็จ กรุณาลองใหม่'
}

async function log(actorId: string, targetId: string | null, action: string, detail: Record<string, unknown> = {}) {
  await admin.from('user_admin_log').insert({ actor_id: actorId, target_id: targetId, action, detail })
}

// ยืนยันรหัสผ่านของคนที่สั่ง แล้วปิด session ที่เกิดจากการตรวจทิ้งทันที
async function passwordOk(email: string, password: unknown): Promise<boolean> {
  if (typeof password !== 'string' || password.length === 0) return false
  const anon = createClient(URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await anon.auth.signInWithPassword({ email, password })
  if (error || !data.session) return false
  await admin.auth.admin.signOut(data.session.access_token, 'local').catch(() => {})
  return true
}

async function listAll() {
  const users = []
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    users.push(...data.users)
    if (data.users.length < 200) break
  }
  const { data: profiles, error: pError } = await admin.from('profiles').select('id, display_name, role')
  if (pError) throw pError
  const byId = new Map(profiles.map((p) => [p.id, p]))
  const { data: logRows, error: lError } = await admin
    .from('user_admin_log')
    .select('id, actor_id, target_id, action, detail, created_at')
    .order('created_at', { ascending: false })
    .limit(100)
  if (lError) throw lError
  const emailById = new Map(users.map((u) => [u.id, u.email]))
  const nameOf = (id: string | null) => (id ? byId.get(id)?.display_name ?? emailById.get(id) ?? '(ลบแล้ว)' : '')
  return {
    users: users.map((u) => ({
      id: u.id,
      email: u.email ?? '',
      displayName: byId.get(u.id)?.display_name ?? null,
      role: byId.get(u.id)?.role ?? null,
      bannedUntil: (u as { banned_until?: string }).banned_until ?? null,
      lastSignInAt: u.last_sign_in_at ?? null,
      createdAt: u.created_at,
    })),
    log: logRows.map((r) => ({
      id: r.id,
      actor: nameOf(r.actor_id),
      target: nameOf(r.target_id),
      action: r.action,
      detail: r.detail,
      createdAt: r.created_at,
    })),
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return fail(405, 'ใช้ POST เท่านั้น')

  // 1) ใครเป็นคนสั่ง: ตรวจ token กับ Supabase Auth (ปลอมไม่ได้)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return fail(401, 'กรุณาเข้าสู่ระบบ')
  const { data: who, error: whoError } = await admin.auth.getUser(token)
  if (whoError || !who.user) return fail(401, 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่')
  const actorUser = who.user

  // 2) บทบาทของคนสั่งจากฐานข้อมูล ไม่เชื่อค่าที่หน้าเว็บส่งมา
  const { data: actorProfile } = await admin.from('profiles').select('role').eq('id', actorUser.id).maybeSingle()
  const actor = { id: actorUser.id, role: actorProfile?.role ?? null }
  const banned = (actorUser as { banned_until?: string }).banned_until
  if (!canManageUsers(actor.role) || (banned && Date.parse(banned) > Date.now())) {
    return fail(403, 'ไม่มีสิทธิ์จัดการผู้ใช้')
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return fail(400, 'ข้อมูลไม่ถูกต้อง')
  }

  try {
    if (body.action === 'list') return reply(200, await listAll())

    if (body.action !== 'create' && body.action !== 'update') return fail(400, 'คำสั่งไม่ถูกต้อง')

    // 3) ยืนยันรหัสผ่านของคนสั่งซ้ำทุกการเขียน
    if (!(await passwordOk(actorUser.email ?? '', body.actorPassword))) {
      return fail(403, 'รหัสผ่านของคุณไม่ถูกต้อง')
    }

    if (body.action === 'create') {
      const input = {
        email: normalizeEmail(body.email),
        password: body.password as string,
        displayName: String(body.displayName ?? '').trim(),
        role: body.role as string,
      }
      const problem = checkCreate(actor.role, input)
      if (problem) return fail(400, problem)

      const { data: created, error } = await admin.auth.admin.createUser({
        email: input.email,
        password: input.password,
        email_confirm: true,
      })
      if (error || !created.user) return fail(400, authError(error))

      const { error: profileError } = await admin
        .from('profiles')
        .insert({ id: created.user.id, display_name: input.displayName, role: input.role })
      if (profileError) {
        // ไม่ทิ้งบัญชีที่ไม่มีบทบาทไว้
        await admin.auth.admin.deleteUser(created.user.id)
        return fail(500, 'บันทึกบทบาทไม่สำเร็จ ยกเลิกการสร้างบัญชีแล้ว')
      }
      await log(actor.id, created.user.id, 'create', {
        email: input.email,
        displayName: input.displayName,
        role: input.role,
      })
      return reply(200, { ok: true, id: created.user.id })
    }

    // update
    const userId = String(body.userId ?? '')
    const { data: targetAuth, error: targetError } = await admin.auth.admin.getUserById(userId)
    if (targetError || !targetAuth.user) return fail(404, 'ไม่พบผู้ใช้')
    const { data: targetProfile } = await admin
      .from('profiles')
      .select('role, display_name')
      .eq('id', userId)
      .maybeSingle()
    const target = { id: userId, role: targetProfile?.role ?? null }

    const raw = (body.changes ?? {}) as Record<string, unknown>
    const changes = {
      displayName: raw.displayName === undefined ? undefined : String(raw.displayName).trim(),
      role: raw.role as string | undefined,
      email: raw.email === undefined ? undefined : normalizeEmail(raw.email),
      password: raw.password as string | undefined,
      banned: raw.banned as boolean | undefined,
    }
    const problem = checkUpdate(actor, target, changes)
    if (problem) return fail(400, problem)

    const done: string[] = []

    if (changes.displayName !== undefined || changes.role !== undefined) {
      const row: Record<string, string> = {}
      if (changes.displayName !== undefined) row.display_name = changes.displayName
      if (changes.role !== undefined) row.role = changes.role
      // ยังไม่มีโปรไฟล์ (สร้างจาก Dashboard แบบเก่า) ต้องมีทั้งชื่อและบทบาท
      const { error } = targetProfile
        ? await admin.from('profiles').update(row).eq('id', userId)
        : await admin.from('profiles').insert({
            id: userId,
            display_name: changes.displayName ?? targetAuth.user.email ?? 'ผู้ใช้',
            role: changes.role ?? 'staff',
          })
      if (error) return fail(500, 'บันทึกชื่อ/บทบาทไม่สำเร็จ')
      await log(actor.id, userId, 'profile', {
        ...(changes.displayName !== undefined && { from: targetProfile?.display_name, displayName: changes.displayName }),
        ...(changes.role !== undefined && { fromRole: targetProfile?.role, role: changes.role }),
      })
      done.push('profile')
    }

    if (changes.email !== undefined && changes.email !== normalizeEmail(targetAuth.user.email)) {
      // ใบอนุญาตให้ตัวดักในฐานข้อมูลยอมให้เปลี่ยนอีเมลครั้งนี้ (supabase/migration_user_admin.sql)
      const { error: grantError } = await admin.from('email_change_grants').upsert({
        user_id: userId,
        new_email: changes.email,
        expires_at: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
      })
      if (grantError) return fail(500, 'เปลี่ยนอีเมลไม่สำเร็จ')
      const { error } = await admin.auth.admin.updateUserById(userId, { email: changes.email, email_confirm: true })
      if (error) {
        await admin.from('email_change_grants').delete().eq('user_id', userId)
        return fail(400, `${done.length ? 'บันทึกบางส่วนแล้ว แต่' : ''}เปลี่ยนอีเมลไม่สำเร็จ: ${authError(error)}`)
      }
      await log(actor.id, userId, 'email', { from: targetAuth.user.email, email: changes.email })
      done.push('email')
    }

    if (changes.password !== undefined) {
      const { error } = await admin.auth.admin.updateUserById(userId, { password: changes.password })
      if (error) {
        return fail(400, `${done.length ? 'บันทึกบางส่วนแล้ว แต่' : ''}เปลี่ยนรหัสผ่านไม่สำเร็จ: ${authError(error)}`)
      }
      // ไม่เก็บรหัสผ่านในประวัติ
      await log(actor.id, userId, 'password')
      done.push('password')
    }

    if (changes.banned !== undefined) {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        ban_duration: changes.banned ? BAN_DURATION : 'none',
      })
      if (error) return fail(400, `${done.length ? 'บันทึกบางส่วนแล้ว แต่' : ''}เปลี่ยนสถานะบัญชีไม่สำเร็จ`)
      await log(actor.id, userId, changes.banned ? 'ban' : 'unban')
      done.push('banned')
    }

    return reply(200, { ok: true, done })
  } catch (thrown) {
    console.error(thrown)
    return fail(500, 'เกิดข้อผิดพลาด กรุณาลองใหม่')
  }
})
