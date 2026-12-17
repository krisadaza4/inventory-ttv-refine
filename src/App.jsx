import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import AppShell from './components/AppShell.jsx'
import ChangelogDialog from './components/ChangelogDialog.jsx'
import LoginForm from './components/LoginForm.jsx'
import ProductsPage from './components/ProductsPage.jsx'
import Sidebar from './components/Sidebar.jsx'
import { lazyPage } from './components/lazyPage.js'
import { APP_NAME, APP_RELEASE, APP_SUBTITLE, MANUAL_URL, ThemeToggle } from './components/TitleBar.jsx'
import { readSeenVersion, saveSeenVersion, shouldShowChangelog } from './lib/changelog.js'
import { toIsoDate } from './lib/dateFormat.js'
import { PAGE, getMenu } from './lib/menu.js'
import { planImageUrls, rememberImageUrls, sameUrls } from './lib/imageUrlCache.js'
import { IMAGE_URL_TTL, LOGO_SIDE, checkImageFile, resizeImage } from './lib/productImages.js'
import { createRepository } from './lib/repositories.js'
import { SESSION_EXPIRED_MESSAGE, msUntilRelogin, reloginTimeout } from './lib/sessionLimit.js'
import { canManageProducts } from './lib/roles.js'
import { getSupabase } from './lib/supabaseClient.js'
import { ERROR_MESSAGE, toThaiError } from './lib/supabaseErrors.js'
import { getInitialTheme, saveTheme, toggleTheme } from './lib/theme.js'

// หน้าแรก (สินค้า) โหลดพร้อมแอป หน้าอื่นโหลดเมื่อเปิดครั้งแรก
const MovementPage = lazyPage(() => import('./components/MovementPage.jsx'))
const AdjustPage = lazyPage(() => import('./components/AdjustPage.jsx'))
const ManagePage = lazyPage(() => import('./components/ManagePage.jsx'))
const HistoryPage = lazyPage(() => import('./components/HistoryPage.jsx'))
const MonthlySalesPage = lazyPage(() => import('./components/MonthlySalesPage.jsx'))
const ShelfMapPage = lazyPage(() => import('./components/ShelfMapPage.jsx'))
const UsersPage = lazyPage(() => import('./components/UsersPage.jsx'))
const CostPage = lazyPage(() => import('./components/CostPage.jsx'))

// หน้าก่อนเข้าโปรแกรม: เข้าสู่ระบบ, กำลังตรวจ, ตั้งค่าไม่ครบ, ไม่มี profile
function Gate({ children, theme, onToggleTheme }) {
  return (
    <div className="gate">
      <div className="gate-box">
        <div className="gate-brand">
          <h1>{APP_NAME}</h1>
          <p>{APP_SUBTITLE}</p>
        </div>
        {children}
        <a className="btn gate-manual" href={MANUAL_URL} target="_blank" rel="noopener">
          <span aria-hidden="true">📘</span> คู่มือการใช้งาน
        </a>
        <p className="gate-note">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </p>
      </div>
    </div>
  )
}

function GateMessage({ title, children }) {
  return (
    <div className="panel">
      <div className="panel-head">{title}</div>
      <div className="panel-body">{children}</div>
    </div>
  )
}

function App() {
  const { client, error: configError } = getSupabase()
  const repository = useMemo(() => (client ? createRepository(client) : null), [client])
  // undefined = กำลังตรวจ session, null = ยังไม่เข้าสู่ระบบ
  const [session, setSession] = useState(client ? undefined : null)
  const [theme, setTheme] = useState(() =>
    getInitialTheme(undefined, window.matchMedia('(prefers-color-scheme: dark)').matches),
  )
  const [signingOut, setSigningOut] = useState(false)
  // เพิ่งเข้าสู่ระบบในหน้านี้ (จากออกจากระบบ → เข้าสู่ระบบ) ไม่ใช่เปิดหน้าโดยยังเข้าสู่ระบบค้างอยู่
  const [freshLogin, setFreshLogin] = useState(false)
  const wasSignedOut = useRef(false)
  // ข้อความบนหน้าเข้าสู่ระบบ (เช่น ครบ 12 ชั่วโมงแล้ว)
  const [loginNotice, setLoginNotice] = useState(null)
  const [signOutError, setSignOutError] = useState(null)

  // ตั้งธีมให้ <html> ก่อนวาดหน้าจอ เพื่อไม่ให้จอกะพริบ
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  // ติดตาม session (INITIAL_SESSION ทำให้รีเฟรชแล้วยังเข้าสู่ระบบอยู่)
  // ห้ามเรียกฟังก์ชัน async ของ Supabase ใน callback นี้ ตามคำแนะนำของ supabase-js
  useEffect(() => {
    if (!client) return undefined
    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (nextSession && wasSignedOut.current) {
        setFreshLogin(true)
        setLoginNotice(null)
      }
      wasSignedOut.current = !nextSession
      setSession(nextSession)
    })
    return () => data.subscription.unsubscribe()
  }, [client])

  // บังคับเข้าสู่ระบบใหม่ทุก 12 ชั่วโมง: ตั้งเวลาไว้ และตรวจซ้ำเมื่อกลับมาที่แท็บ (เครื่องหลับแล้วตัวจับเวลาอาจช้า)
  // session ใหม่ (ต่ออายุ token ทุกชั่วโมง) ทำให้ตั้งเวลาใหม่เอง
  useEffect(() => {
    if (!client || !session) return undefined
    const lastSignIn = session.user?.last_sign_in_at
    const remaining = msUntilRelogin(lastSignIn)
    if (remaining === null) return undefined
    let done = false
    const check = () => {
      const left = msUntilRelogin(lastSignIn)
      if (done || left === null || left > 0) return
      done = true
      wasSignedOut.current = true
      setSession(null)
      setLoginNotice(SESSION_EXPIRED_MESSAGE)
      client.auth.signOut({ scope: 'local' }).catch(() => {})
    }
    const timer = setTimeout(check, reloginTimeout(remaining))
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [client, session])

  const handleToggleTheme = () => {
    const next = toggleTheme(theme)
    setTheme(next)
    saveTheme(next)
  }

  // ออกจากระบบเฉพาะเบราว์เซอร์นี้ ล้าง session ทันทีเพื่อล้างข้อมูลออกจาก state
  const handleSignOut = async () => {
    setSigningOut(true)
    setSignOutError(null)
    try {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) setSignOutError(toThaiError(error))
      else {
        wasSignedOut.current = true
        setSession(null)
      }
    } catch (thrown) {
      setSignOutError(toThaiError(thrown))
    }
    setSigningOut(false)
  }

  const gateProps = { theme, onToggleTheme: handleToggleTheme }

  if (configError) {
    return (
      <Gate {...gateProps}>
        <GateMessage title="ตั้งค่าไม่ครบ">
          <p className="alert" role="alert">
            {configError}
          </p>
        </GateMessage>
      </Gate>
    )
  }

  if (session === undefined) {
    return (
      <Gate {...gateProps}>
        <GateMessage title="กรุณารอสักครู่">
          <p role="status">กำลังตรวจสอบการเข้าสู่ระบบ…</p>
        </GateMessage>
      </Gate>
    )
  }

  if (session === null) {
    return (
      <Gate {...gateProps}>
        <LoginForm auth={client.auth} notice={loginNotice} />
      </Gate>
    )
  }

  // key ตามผู้ใช้: เปลี่ยนบัญชีหรือออกจากระบบแล้ว state เดิมถูกล้างทั้งหมด
  return (
    <SignedIn
      key={session.user.id}
      userId={session.user.id}
      repository={repository}
      gateProps={gateProps}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      signingOut={signingOut}
      signOutError={signOutError}
      onSignOut={handleSignOut}
      freshLogin={freshLogin}
    />
  )
}

// เข้าสู่ระบบแล้ว: โหลด profile ก่อน ไม่มี profile = ยังไม่ได้กำหนดบทบาท
function SignedIn({ userId, repository, gateProps, theme, onToggleTheme, signingOut, signOutError, onSignOut, freshLogin }) {
  // undefined = กำลังโหลด
  const [profile, setProfile] = useState(undefined)
  const [loadError, setLoadError] = useState(null)
  const [attempt, setAttempt] = useState(0)

  // ไม่ใช้ผลที่มาช้าหลังออกจากระบบหรือกดลองใหม่ไปแล้ว
  useEffect(() => {
    let active = true
    repository.getMyProfile(userId).then(({ profile: loaded, error }) => {
      if (!active) return
      setLoadError(error)
      setProfile(error ? undefined : loaded)
    })
    return () => {
      active = false
    }
  }, [repository, userId, attempt])

  const retry = () => {
    setLoadError(null)
    setAttempt((n) => n + 1)
  }

  const signOutButton = (
    <button type="button" className="btn" onClick={onSignOut} disabled={signingOut}>
      {signingOut ? 'กำลังออก…' : 'ออกจากระบบ'}
    </button>
  )

  if (loadError) {
    return (
      <Gate {...gateProps}>
        <GateMessage title="โหลดข้อมูลผู้ใช้ไม่สำเร็จ">
          <p className="alert" role="alert">
            {loadError}
          </p>
          <button type="button" className="btn primary" onClick={retry}>
            ลองใหม่
          </button>{' '}
          {signOutButton}
        </GateMessage>
      </Gate>
    )
  }

  if (profile === undefined) {
    return (
      <Gate {...gateProps}>
        <GateMessage title="กรุณารอสักครู่">
          <p role="status">กำลังโหลดข้อมูลผู้ใช้…</p>
        </GateMessage>
      </Gate>
    )
  }

  if (profile === null) {
    return (
      <Gate {...gateProps}>
        <GateMessage title="ยังเข้าใช้งานไม่ได้">
          {signOutError && (
            <p className="alert" role="alert">
              {signOutError}
            </p>
          )}
          <p>{ERROR_MESSAGE.NO_PROFILE}</p>
          {signOutButton}
        </GateMessage>
      </Gate>
    )
  }

  return (
    <Workspace
      profile={profile}
      userId={userId}
      repository={repository}
      theme={theme}
      onToggleTheme={onToggleTheme}
      signingOut={signingOut}
      signOutError={signOutError}
      onSignOut={onSignOut}
      freshLogin={freshLogin}
    />
  )
}

// หน้าโปรแกรมหลัก: โหลดสินค้าครั้งเดียวแล้วใช้ร่วมกันทุกหน้า
function Workspace({ profile, userId, repository, theme, onToggleTheme, signingOut, signOutError, onSignOut, freshLogin }) {
  const [page, setPage] = useState(PAGE.PRODUCTS)
  // รวมสินค้าที่ปิดใช้งาน (ใช้ในหน้าจัดการสินค้า) หน้าอื่นใช้เฉพาะที่เปิดใช้งาน
  const [allProducts, setAllProducts] = useState([])
  // 'loading' | 'ready' | 'error'
  const [loadState, setLoadState] = useState('loading')
  const [loadError, setLoadError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  // กดรับเข้า/เบิกออกจากตารางสินค้า: หน้ารับเข้า / เบิกออก (T4.4) เลือกสินค้าและประเภทไว้ให้
  const [moveIntent, setMoveIntent] = useState(null)
  // ผังชั้นวาง: สินค้าอยู่ช่องไหน (ใช้ทั้งหน้าผังและบรรทัด "ที่เก็บ" ในตารางสินค้า) ยังไม่รัน migration = ว่าง
  const [placements, setPlacements] = useState([])
  const [placementsError, setPlacementsError] = useState(null)
  const [placementsAttempt, setPlacementsAttempt] = useState(0)
  // กดรหัสช่องในตารางสินค้า: เปิดผังที่ช่องนั้น
  const [shelfFocus, setShelfFocus] = useState(null)
  // { [imagePath]: signed URL } ขอใหม่ทุกครั้งที่โหลดสินค้า (ลิงก์ใช้ได้ 1 ชั่วโมง)
  const [imageUrls, setImageUrls] = useState({})
  // signed URL ที่ขอไว้แล้ว ใช้ซ้ำจนใกล้หมดอายุ (lib/imageUrlCache.js) imageTick = ตรวจอายุ URL ซ้ำทุก 5 นาทีตอนเปิดหน้าค้างไว้
  const imageUrlCache = useRef(new Map())
  const [imageTick, setImageTick] = useState(0)
  // โลโก้ร้าน (null = ยังไม่ตั้ง)
  const [logoUrl, setLogoUrl] = useState(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoError, setLogoError] = useState(null)
  // หน้าต่าง "มีอะไรใหม่": เปิดเองทุกครั้งที่เพิ่งเข้าสู่ระบบ ยกเว้นติ๊ก "ไม่แสดงอีก" ไว้ที่เวอร์ชันนี้
  const [seenBefore, setSeenBefore] = useState(() => readSeenVersion())
  const [showChangelog, setShowChangelog] = useState(() => shouldShowChangelog(seenBefore, APP_RELEASE, freshLogin))
  const closeChangelog = (hideUntilNext) => {
    const next = hideUntilNext ? APP_RELEASE : null
    saveSeenVersion(next)
    setSeenBefore(next)
    setShowChangelog(false)
  }

  useEffect(() => {
    let active = true
    repository.getLogoUrl().then(({ url }) => {
      if (active) setLogoUrl(url)
    })
    return () => {
      active = false
    }
  }, [repository])

  const handleLogo = async (file) => {
    const problem = checkImageFile(file)
    if (problem) {
      setLogoError(problem)
      return
    }
    setLogoBusy(true)
    setLogoError(null)
    try {
      const { error } = await repository.uploadLogo(await resizeImage(file, LOGO_SIDE))
      if (error) setLogoError(error)
      else setLogoUrl((await repository.getLogoUrl()).url)
    } catch (thrown) {
      setLogoError(thrown.message)
    } finally {
      setLogoBusy(false)
    }
  }

  useEffect(() => {
    const timer = setInterval(() => setImageTick((n) => n + 1), 5 * 60 * 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const paths = allProducts.map((p) => p.imagePath).filter(Boolean)
    if (paths.length === 0) return undefined
    let active = true
    const cache = imageUrlCache.current
    const { urls: reused, toSign } = planImageUrls(cache, paths)
    const publish = (urls) => setImageUrls((current) => (sameUrls(current, urls) ? current : urls))
    if (toSign.length === 0) {
      rememberImageUrls(cache, {}, paths, IMAGE_URL_TTL)
      publish(reused)
      return undefined
    }
    repository.signImageUrls(toSign).then(({ urls: signed }) => {
      if (!active) return
      rememberImageUrls(cache, signed, paths, IMAGE_URL_TTL)
      publish({ ...reused, ...signed })
    })
    return () => {
      active = false
    }
  }, [repository, allProducts, imageTick])

  useEffect(() => {
    let active = true
    repository.listProducts({ includeInactive: true }).then(({ products: loaded, error }) => {
      if (!active) return
      if (error) {
        setLoadError(error)
        setLoadState('error')
      } else {
        setAllProducts(loaded)
        setLoadState('ready')
      }
    })
    return () => {
      active = false
    }
  }, [repository, attempt])

  useEffect(() => {
    let active = true
    repository.listPlacements().then(({ placements: loaded, error }) => {
      if (!active) return
      setPlacementsError(error)
      if (!error) setPlacements(loaded)
    })
    return () => {
      active = false
    }
  }, [repository, placementsAttempt])

  const reloadPlacements = () => setPlacementsAttempt((n) => n + 1)

  const openShelf = (cell) => {
    setShelfFocus((current) => ({ zoneCode: cell.zoneCode, col: cell.col, level: cell.level, seq: (current?.seq ?? 0) + 1 }))
    setPage(PAGE.SHELF)
  }

  const reloadProducts = () => {
    setLoadState('loading')
    setAttempt((n) => n + 1)
  }

  const handleMove = (product, type) => {
    // seq ทำให้กดซ้ำสินค้าเดิมแล้วฟอร์มเริ่มใหม่
    setMoveIntent((current) => ({ productId: product.id, type, seq: (current?.seq ?? 0) + 1 }))
    setPage(PAGE.MOVE)
  }

  const goHome = () => setPage(PAGE.PRODUCTS)

  // หน้าที่บทบาทนี้เปิดไม่ได้ (เช่น staff) กลับไปหน้าแรก
  const allowed = getMenu(profile.role).some((group) => group.items.some((item) => item.page === page))
  const currentPage = allowed ? page : PAGE.PRODUCTS
  const products = allProducts.filter((p) => p.active)
  const today = toIsoDate(new Date())

  return (
    <AppShell
      titleBar={{
        profile,
        theme,
        onToggleTheme,
        signingOut,
        onSignOut,
        onHome: goHome,
        onWhatsNew: () => setShowChangelog(true),
        logo: { url: logoUrl, canChange: canManageProducts(profile.role), busy: logoBusy, onPick: handleLogo },
      }}
      sidebar={
        <Sidebar
          role={profile.role}
          page={currentPage}
          onChange={setPage}
        />
      }
      statusBar={{
        connected: loadState !== 'error',
        productCount: loadState === 'ready' ? products.length : null,
        today,
      }}
    >
      {showChangelog && <ChangelogDialog open current={APP_RELEASE} seen={seenBefore} onClose={closeChangelog} />}
      {signOutError && (
        <p className="alert" role="alert">
          {signOutError}
        </p>
      )}
      {logoError && (
        <p className="alert" role="alert">
          เปลี่ยนโลโก้ไม่สำเร็จ: {logoError}
        </p>
      )}
      {currentPage === PAGE.PRODUCTS && (
        <ProductsPage
          products={products}
          imageUrls={imageUrls}
          loadState={loadState}
          loadError={loadError}
          onRetry={reloadProducts}
          onMove={handleMove}
          role={profile.role}
          today={today}
          repository={repository}
          placements={placements}
          onOpenShelf={openShelf}
        />
      )}
      <Suspense
        fallback={
          <p className="empty" role="status">
            กำลังโหลดหน้า…
          </p>
        }
      >
        {currentPage === PAGE.MOVE && (
          <MovementPage
            key={moveIntent?.seq ?? 0}
            products={products}
            imageUrls={imageUrls}
            loadState={loadState}
            role={profile.role}
            today={today}
            intent={moveIntent}
            repository={repository}
            onSaved={reloadProducts}
          />
        )}
        {currentPage === PAGE.ADJUST && (
          <AdjustPage
            products={products}
            imageUrls={imageUrls}
            loadState={loadState}
            role={profile.role}
            today={today}
            repository={repository}
            onSaved={reloadProducts}
          />
        )}
        {currentPage === PAGE.MANAGE && (
          <ManagePage
            allProducts={allProducts}
            imageUrls={imageUrls}
            loadState={loadState}
            loadError={loadError}
            onRetry={reloadProducts}
            repository={repository}
            onChanged={reloadProducts}
          />
        )}
        {currentPage === PAGE.HISTORY && (
          <HistoryPage allProducts={allProducts} repository={repository} />
        )}
        {currentPage === PAGE.SHELF && (
          <ShelfMapPage
            allProducts={allProducts}
            imageUrls={imageUrls}
            role={profile.role}
            repository={repository}
            placements={placements}
            placementsError={placementsError}
            onPlacementsChanged={reloadPlacements}
            focus={shelfFocus}
          />
        )}
        {currentPage === PAGE.USERS && <UsersPage profile={profile} userId={userId} repository={repository} />}
        {currentPage === PAGE.SALES && (
          <MonthlySalesPage
            allProducts={allProducts}
            imageUrls={imageUrls}
            loadState={loadState}
            repository={repository}
          />
        )}
        {currentPage === PAGE.COST && (
          <CostPage allProducts={allProducts} loadState={loadState} repository={repository} />
        )}
      </Suspense>
    </AppShell>
  )
}

export default App
