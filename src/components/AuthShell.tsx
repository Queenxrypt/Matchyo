import type { ReactNode } from 'react'
import { Container } from './Container'
import { HorizonGlow } from './HorizonGlow'

type AuthShellProps = {
  eyebrow: string
  title: string
  intro: string
  children: ReactNode
  footer: ReactNode
}

/** Shared frame for the login and sign-up screens, matching the landing hero. */
export function AuthShell({ eyebrow, title, intro, children, footer }: AuthShellProps) {
  return (
    <section
      aria-labelledby="auth-heading"
      className="relative isolate -mt-18 flex flex-1 items-center overflow-hidden pt-18"
    >
      <HorizonGlow />
      <Container className="relative grid gap-12 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_28rem] lg:items-center lg:gap-16">
        <div className="max-w-xl">
          <p className="text-sm font-semibold tracking-widest text-orange uppercase">{eyebrow}</p>
          <h1
            id="auth-heading"
            className="mt-4 text-4xl leading-[1.05] font-bold tracking-[-0.03em] text-warm-white sm:text-5xl"
          >
            {title}
          </h1>
          <p className="mt-5 text-lg leading-relaxed text-warm-white/80">{intro}</p>
        </div>

        <div className="rounded-3xl border border-burgundy/70 bg-ink/85 p-6 shadow-[inset_0_1px_0_rgb(255_226_210/0.06),0_30px_60px_-30px_rgb(0_0_0/0.8)] backdrop-blur-sm sm:p-8">
          {children}
          <div className="mt-6 border-t border-warm-white/10 pt-5 text-sm text-grey">{footer}</div>
        </div>
      </Container>
    </section>
  )
}
