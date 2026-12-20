import { Container } from '../components/Container'

/**
 * Shown when a signed-in participant reaches a page they don't have access to
 * (admin routes). It deliberately looks like a 404 so it reveals nothing about
 * what exists behind the guard.
 */
export function NotAvailablePage() {
  return (
    <Container className="py-24">
      <p className="text-sm font-semibold uppercase tracking-widest text-orange">404</p>
      <h1 className="mt-3 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        Page not found
      </h1>
      <p className="mt-4 max-w-md text-warm-white/70">
        This page doesn’t exist or isn’t available.
      </p>
    </Container>
  )
}
