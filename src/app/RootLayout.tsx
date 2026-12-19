import { Link, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'
import { SignOutButton } from '../components/SignOutButton'
import { Wordmark } from '../components/Wordmark'

const currentYear = new Date().getFullYear()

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
      <ButtonRouteLink to="/login" variant="outline" size="sm" className="hidden sm:inline-flex">
        Log in
      </ButtonRouteLink>
      <ButtonRouteLink to="/signup" variant="primary" size="sm">
        Get started
      </ButtonRouteLink>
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
          <Link to="/" className="rounded-sm">
            <Wordmark size="sm" />
          </Link>

          <nav aria-label="Main" className="hidden md:block">
            <ul className="flex items-center gap-8 text-sm text-warm-white/85">
              <li>
                <Link to="/hackathons" className="rounded-sm transition-colors hover:text-orange">
                  Hackathons
                </Link>
              </li>
              <li>
                <a href="/#how-it-works" className="rounded-sm transition-colors hover:text-orange">
                  How it works
                </a>
              </li>
              {signedIn && (
                <li>
                  <Link to="/my-hackathons" className="rounded-sm transition-colors hover:text-orange">
                    My hackathons
                  </Link>
                </li>
              )}
              {isAdmin === true && (
                <li>
                  <Link to="/admin/hackathons" className="rounded-sm transition-colors hover:text-orange">
                    Admin
                  </Link>
                </li>
              )}
            </ul>
          </nav>

          <HeaderActions />
        </Container>
      </header>

      <main id="main" className="flex flex-1 flex-col">
        <Outlet />
      </main>

      <footer className="border-t border-burgundy/60 bg-ink">
        <Container className="flex flex-col gap-6 py-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Wordmark size="sm" />
            <p className="mt-3 text-sm text-warm-white/80">Find your people. Build together.</p>
          </div>
          <p className="text-sm text-grey">© {currentYear} Matchyo</p>
        </Container>
      </footer>
    </div>
  )
}
