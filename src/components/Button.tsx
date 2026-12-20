import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent } from 'react'
import { Link, type LinkProps } from 'react-router-dom'

type ButtonVariant = 'primary' | 'outline'
type ButtonSize = 'sm' | 'md'

type StyleProps = {
  variant?: ButtonVariant
  size?: ButtonSize
}

// Colour, border and shadow ease in over 200ms; the 1px press offset is the
// only movement, and it is removed for reduced-motion users.
const base =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform] duration-200 ease-out active:translate-y-px motion-reduce:transition-none motion-reduce:active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 disabled:active:translate-y-0'

// Disabled buttons keep their resting look: no hover lift and no press state.
const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-orange text-ink hover:bg-coral hover:shadow-[0_8px_22px_-10px_rgb(255_109_41/0.75)] active:bg-coral/90 active:shadow-none disabled:hover:bg-orange disabled:hover:shadow-none',
  outline:
    'border border-warm-white/35 text-warm-white hover:border-warm-white/75 hover:bg-warm-white/[0.06] active:border-warm-white active:bg-warm-white/10 disabled:hover:border-warm-white/35 disabled:hover:bg-transparent disabled:active:bg-transparent',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'px-4 py-1.5 text-sm',
  md: 'px-6 py-3 text-[0.95rem]',
}

// Unfinished features keep brand colours but are inert, with a visible "Soon" badge.
const comingSoonVariants: Record<ButtonVariant, string> = {
  primary: 'cursor-not-allowed bg-orange text-ink',
  outline: 'cursor-not-allowed border border-warm-white/35 text-warm-white/80',
}

const soonBadge: Record<ButtonVariant, string> = {
  primary: 'bg-ink/15 text-ink/80',
  outline: 'bg-warm-white/10 text-grey',
}

function classes({ variant = 'primary', size = 'md' }: StyleProps, extra = '') {
  return `${base} ${variants[variant]} ${sizes[size]} ${extra}`
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  StyleProps & {
    /** Marks a feature that is not built yet: visibly dimmed, announced, and inert. */
    comingSoon?: boolean
  }

export function Button({
  variant,
  size,
  comingSoon = false,
  className = '',
  type = 'button',
  onClick,
  children,
  ...props
}: ButtonProps) {
  if (comingSoon) {
    const v = variant ?? 'primary'
    const block = (event: MouseEvent<HTMLButtonElement>) => event.preventDefault()
    return (
      <button
        type="button"
        aria-disabled="true"
        title="Coming soon"
        onClick={block}
        className={`inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap ${sizes[size ?? 'md']} ${comingSoonVariants[v]} ${className}`}
        {...props}
      >
        {children}
        <span
          className={`rounded-full px-1.5 py-px text-[0.6rem] font-semibold tracking-wider uppercase ${soonBadge[v]}`}
        >
          <span className="sr-only">(coming </span>Soon<span className="sr-only">)</span>
        </span>
      </button>
    )
  }

  return (
    <button type={type} onClick={onClick} className={classes({ variant, size }, className)} {...props}>
      {children}
    </button>
  )
}

type ButtonLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & StyleProps

/** A working link styled as a button (e.g. same-page anchors). */
export function ButtonLink({ variant, size, className = '', ...props }: ButtonLinkProps) {
  return <a className={classes({ variant, size }, className)} {...props} />
}

type ButtonRouteLinkProps = LinkProps & StyleProps

/** An in-app route link (client-side navigation) styled as a button. */
export function ButtonRouteLink({ variant, size, className = '', ...props }: ButtonRouteLinkProps) {
  return <Link className={classes({ variant, size }, className)} {...props} />
}
