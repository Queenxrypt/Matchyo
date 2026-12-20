import { ButtonRouteLink } from '../components/Button'
import { Container } from '../components/Container'

export function NotFoundPage() {
  return (
    <Container className="py-24">
      <p className="text-sm font-semibold uppercase tracking-widest text-orange">404</p>
      <h1 className="mt-3 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        Page not found
      </h1>
      <p className="mt-4 max-w-md text-warm-white/70">
        The page you’re looking for doesn’t exist or isn’t available yet.
      </p>
      <ButtonRouteLink to="/" variant="primary" className="mt-8">
        Back to home
      </ButtonRouteLink>
    </Container>
  )
}
