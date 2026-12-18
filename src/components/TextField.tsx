import { useId, type InputHTMLAttributes } from 'react'

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  label: string
  error?: string
  hint?: string
}

/** Labelled text input with an accessible hint and error message. */
export function TextField({ label, error, hint, className = '', ...props }: TextFieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ')

  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-warm-white">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`mt-2 block w-full rounded-xl border bg-ink/70 px-4 py-3 text-[0.95rem] text-warm-white placeholder:text-grey/60 transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange ${
          error ? 'border-coral' : 'border-warm-white/20 hover:border-warm-white/40'
        }`}
        {...props}
      />
      {hint && !error && (
        <p id={hintId} className="mt-2 text-xs text-grey">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-2 text-sm text-coral">
          {error}
        </p>
      )}
    </div>
  )
}
