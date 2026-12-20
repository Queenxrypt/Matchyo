import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'

type FieldShellProps = {
  label: string
  error?: string
  hint?: string
  hideLabel?: boolean
  children: (ids: { id: string; describedBy: string | undefined; errorId: string }) => ReactNode
}

/** Shared label / hint / error structure for form fields. */
function FieldShell({ label, error, hint, hideLabel = false, children }: FieldShellProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ')

  return (
    <div>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'block text-sm font-medium text-warm-white'}>
        {label}
      </label>
      {children({ id, describedBy: describedBy || undefined, errorId })}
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

const controlClass = (error?: string) =>
  `mt-2 block w-full rounded-xl border bg-ink/70 px-4 py-3 text-[0.95rem] text-warm-white placeholder:text-grey/60 transition-colors duration-200 motion-reduce:transition-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange ${
    error ? 'border-coral' : 'border-warm-white/20 hover:border-warm-white/40'
  }`

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  label: string
  error?: string
  hint?: string
  hideLabel?: boolean
}

/** Labelled text input with an accessible hint and error message. */
export function TextField({ label, error, hint, hideLabel, className = '', ...props }: TextFieldProps) {
  return (
    <FieldShell label={label} error={error} hint={hint} hideLabel={hideLabel}>
      {({ id, describedBy }) => (
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${controlClass(error)} ${className}`}
          {...props}
        />
      )}
    </FieldShell>
  )
}

type TextAreaFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & {
  label: string
  error?: string
  hint?: string
  hideLabel?: boolean
}

export function TextAreaField({ label, error, hint, hideLabel, className = '', ...props }: TextAreaFieldProps) {
  return (
    <FieldShell label={label} error={error} hint={hint} hideLabel={hideLabel}>
      {({ id, describedBy }) => (
        <textarea
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${controlClass(error)} min-h-28 resize-y ${className}`}
          {...props}
        />
      )}
    </FieldShell>
  )
}

type SelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & {
  label: string
  error?: string
  hint?: string
  hideLabel?: boolean
}

export function SelectField({ label, error, hint, hideLabel, className = '', children, ...props }: SelectFieldProps) {
  return (
    <FieldShell label={label} error={error} hint={hint} hideLabel={hideLabel}>
      {({ id, describedBy }) => (
        <select
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${controlClass(error)} ${className}`}
          {...props}
        >
          {children}
        </select>
      )}
    </FieldShell>
  )
}
