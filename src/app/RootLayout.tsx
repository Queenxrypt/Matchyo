import { Link, Outlet } from 'react-router-dom'
import { Button } from '../components/Button'
import { Container } from '../components/Container'
import { Wordmark } from '../components/Wordmark'

const currentYear = new Date().getFullYear()

export function RootLayout() {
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
                <span
                  aria-disabled="true"
                  title="Coming soon"
                  className="inline-flex cursor-not-allowed items-center gap-2 text-warm-white/50"
                >
                  Hackathons
                  <span className="rounded-full border border-warm-white/15 px-1.5 py-px text-[0.65rem] font-medium tracking-wide text-grey uppercase">
                    Soon
                  </span>
                </span>
              </li>
              <li>
                <a href="/#how-it-works" className="rounded-sm transition-colors hover:text-orange">
                  How it works
                </a>
              </li>
            </ul>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden sm:block">
              <Button variant="outline" size="sm" comingSoon>
                Log in
              </Button>
            </div>
            <Button variant="primary" size="sm" comingSoon>
              Get started
            </Button>
          </div>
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
