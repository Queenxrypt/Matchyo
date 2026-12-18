import { useAuth } from '../auth/AuthContext'
import { Container } from '../components/Container'
import { SignOutButton } from '../components/SignOutButton'

/**
 * Signed-in landing screen. For now it shows only real account data; hackathon
 * membership, interviews and matches are added in later stages.
 */
export function DashboardPage() {
  const { user } = useAuth()

  return (
    <Container className="py-16 sm:py-24">
      <p className="text-sm font-semibold tracking-widest text-orange uppercase">Dashboard</p>
      <h1 className="mt-4 text-4xl font-bold tracking-[-0.03em] text-warm-white sm:text-5xl">
        You’re signed in.
      </h1>

      <section
        aria-labelledby="account-heading"
        className="mt-10 max-w-xl rounded-3xl border border-burgundy/70 bg-linear-to-b from-[#211315] to-ink p-6 sm:p-8"
      >
        <h2 id="account-heading" className="text-lg font-semibold text-warm-white">
          Your account
        </h2>
        <dl className="mt-5 space-y-4 text-sm">
          <div>
            <dt className="text-grey">Email</dt>
            <dd className="mt-1 break-all text-base text-warm-white">{user?.email}</dd>
          </div>
          {user?.created_at && (
            <div>
              <dt className="text-grey">Member since</dt>
              <dd className="mt-1 text-base text-warm-white">
                {new Date(user.created_at).toLocaleDateString(undefined, { dateStyle: 'long' })}
              </dd>
            </div>
          )}
        </dl>
        <div className="mt-8">
          <SignOutButton variant="outline" />
        </div>
      </section>
    </Container>
  )
}
