import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { SignOutButton } from '../components/SignOutButton'
import { Wordmark } from '../components/Wordmark'

const currentYear = new Date().getFullYear()

/**
 * Shared link feedback. Inactive links tint orange and fade in a faint
 * underline on hover; the current page keeps a solid orange underline in
 * warm white, so hover never looks like the active state.
 */
const LINK_BASE =
  'rounded-sm underline underline-offset-[6px] transition-colors duration-200 ease-out motion-reduce:transition-none'
const LINK_IDLE = 'text-warm-white/85 decoration-transparent hover:text-orange hover:decoration-orange/40 active:text-coral'
const LINK_CURRENT = 'text-warm-white decoration-orange hover:text-orange'
const FOOTER_LINK = `${LINK_BASE} text-warm-white/80 decoration-transparent hover:text-orange hover:decoration-orange/40 active:text-coral`

/** Nav link with a clear active-page indicator and smooth colour feedback. */
function MainNavLink({
  to,
  children,
  className = '',
}: {
  to: string
  children: string
  className?: string
}) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) => `${LINK_BASE} ${className} ${isActive ? LINK_CURRENT : LINK_IDLE}`}
    >
      {children}
    </NavLink>
  )
}

function HeaderActions() {
  const { status } = useAuth()

  // Reserve the space while the session is restored to avoid a flash of the wrong buttons.
  if (status === 'loading') return <div className="h-8 w-40" aria-hidden="true" />

  if (status === 'authenticated') {
    return (
      <div className="flex items-center gap-2 sm:gap-3">
        <ButtonRouteLink to="/dashboard" variant="primary" size="sm">
          Dashboard
        </ButtonRouteLink>
        <SignOutButton variant="outline" size="sm" />
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 sm:gap-3">
      {/* Wrapped so the button's own inline-flex never overrides the breakpoint hide. */}
      <span className="hidden sm:inline-flex">
        <ButtonRouteLink to="/login" variant="outline" size="sm">
          Log in
        </ButtonRouteLink>
      </span>
      <ButtonRouteLink to="/signup" variant="primary" size="sm">
        Get started
      </ButtonRouteLink>
    </div>
  )
}

/**
 * Compact disclosure menu for phones: the header keeps its fixed height on
 * every breakpoint, and the panel overlays content instead of pushing it, so
 * hero layouts that tuck under the header are unaffected. Nothing depends on
 * hover; it opens on click or keyboard and closes on navigation or Escape.
 */
function MobileMenu() {
  const { status, isAdmin } = useAuth()
  const signedIn = status === 'authenticated'
  const location = useLocation()
  // The menu is open only for the location it was opened on, so any
  // navigation (a link in the panel, the logo, back/forward) closes it
  // without needing an effect.
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === location.key
  const setOpen = (value: boolean) => setOpenAt(value ? location.key : null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenAt(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="relative md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav"
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-2 rounded-full border border-warm-white/35 px-4 py-1.5 text-sm font-semibold text-warm-white transition-colors duration-200 ease-out hover:border-warm-white/75 hover:bg-warm-white/[0.06] active:border-warm-white active:bg-warm-white/10 motion-reduce:transition-none"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="size-4">
          {open ? (
            <path d="M5 5l14 14M19 5L5 19" />
          ) : (
            <>
              <path d="M4 7h16" />
              <path d="M4 12h16" />
              <path d="M4 17h16" />
            </>
          )}
        </svg>
        {open ? 'Close' : 'Menu'}
      </button>
      {open && (
        <nav
          id="mobile-nav"
          aria-label="Main"
          className="absolute top-full right-0 mt-2 w-64 rounded-2xl border border-burgundy/70 bg-ink p-3 shadow-[0_30px_60px_-30px_rgb(0_0_0/0.9)]"
        >
          <ul className="space-y-1 text-sm">
            <li>
              <MainNavLink to="/hackathons" className="block py-1">
                Hackathons
              </MainNavLink>
            </li>
            <li>
              <a href="/#how-it-works" className={`${LINK_BASE} ${LINK_IDLE} block py-1`}>
                How it works
              </a>
            </li>
            {signedIn && (
              <li>
                <MainNavLink to="/my-hackathons" className="block py-1">
                  My hackathons
                </MainNavLink>
              </li>
            )}
            {signedIn && (
              <li>
                <MainNavLink to="/dashboard" className="block py-1">
                  Dashboard
                </MainNavLink>
              </li>
            )}
            {!signedIn && (
              <li>
                <MainNavLink to="/login" className="block py-1">
                  Log in
                </MainNavLink>
              </li>
            )}
            {isAdmin === true && (
              <li>
                <MainNavLink to="/admin/hackathons" className="block py-1">
                  Admin
                </MainNavLink>
              </li>
            )}
          </ul>
        </nav>
      )}
    </div>
  )
}

export function RootLayout() {
  const { status, isAdmin } = useAuth()
  const signedIn = status === 'authenticated'

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-orange focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>

      <header className="relative z-20">
        <Container className="flex h-18 items-center justify-between gap-4">
          <Link
            to="/"
            className="shrink-0 rounded-sm opacity-100 transition-opacity duration-200 hover:opacity-85 active:opacity-75 motion-reduce:transition-none"
          >
            <Wordmark size="sm" />
          </Link>

          <nav aria-label="Main" className="hidden md:block">
            <ul className="flex items-center gap-8 text-sm">
              <li>
                <MainNavLink to="/hackathons">Hackathons</MainNavLink>
              </li>
              <li>
                <a href="/#how-it-works" className={`${LINK_BASE} ${LINK_IDLE}`}>
                  How it works
                </a>
              </li>
              {signedIn && (
                <li>
                  <MainNavLink to="/my-hackathons">My hackathons</MainNavLink>
                </li>
              )}
              {isAdmin === true && (
                <li>
                  <MainNavLink to="/admin/hackathons">Admin</MainNavLink>
                </li>
              )}
            </ul>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <HeaderActions />
            <MobileMenu />
          </div>
        </Container>
      </header>

      <main id="main" className="flex flex-1 flex-col">
        <Outlet />
      </main>

      <footer className="border-t border-burgundy/60 bg-ink">
        <Container className="flex flex-col gap-8 py-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Wordmark size="sm" />
            <p className="mt-3 text-sm text-warm-white/80">Find your people. Build together.</p>
          </div>
          <nav aria-label="Footer">
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <li>
                <Link
                  to="/hackathons"
                  className={FOOTER_LINK}
                >
                  Hackathons
                </Link>
              </li>
              <li>
                <a
                  href="/#how-it-works"
                  className={FOOTER_LINK}
                >
                  How it works
                </a>
              </li>
              {signedIn ? (
                <li>
                  <Link
                    to="/my-hackathons"
                    className={FOOTER_LINK}
                  >
                    My hackathons
                  </Link>
                </li>
              ) : (
                <li>
                  <Link
                    to="/signup"
                    className={FOOTER_LINK}
                  >
                    Create an account
                  </Link>
                </li>
              )}
              {isAdmin === true && (
                <li>
                  <Link
                    to="/admin/hackathons"
                    className={FOOTER_LINK}
                  >
                    Admin
                  </Link>
                </li>
              )}
            </ul>
          </nav>
          <p className="text-sm text-grey">© {currentYear} Matchyo</p>
        </Container>
      </footer>
    </div>
  )
}
