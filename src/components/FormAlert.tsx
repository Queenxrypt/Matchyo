import type { ReactNode } from 'react'

type FormAlertProps = {
  tone?: 'error' | 'info'
  children: ReactNode
}

/** Form-level message announced to screen readers when it appears. */
export function FormAlert({ tone = 'error', children }: FormAlertProps) {
  const styles =
    tone === 'error'
      ? 'border-coral/50 bg-coral/10 text-warm-white'
      : 'border-warm-white/20 bg-warm-white/5 text-warm-white'
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${styles}`}
    >
      {children}
    </div>
  )
}
