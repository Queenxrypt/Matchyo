import { Link } from 'react-router-dom'
import { Container } from '../components/Container'

export function NotFoundPage() {
  return (
    <Container className="py-24">
      <p className="text-sm font-semibold uppercase tracking-widest text-orange">404</p>
      <h1 className="mt-3 text-4xl font-extrabold tracking-tight">Page not found</h1>
      <p className="mt-4 max-w-md text-warm-white/70">
        The page you’re looking for doesn’t exist or isn’t available yet.
      </p>
      <Link
        to="/"
        className="mt-8 inline-flex rounded-full bg-orange px-6 py-3 text-sm font-semibold text-ink transition-colors hover:bg-coral"
      >
        Back to home
      </Link>
    </Container>
  )
}
