import { useId } from 'react'

type WordmarkSize = 'sm' | 'md' | 'lg'

type WordmarkProps = {
  size?: WordmarkSize
  className?: string
}

const sizes: Record<WordmarkSize, string> = {
  sm: 'text-[1.4rem]',
  md: 'text-3xl',
  lg: 'text-6xl sm:text-8xl',
}

/**
 * Matchyo logo: warm-white "match", orange "yo" and a curved orange underline
 * sweeping beneath "yo". Rendered as text + inline SVG so it stays crisp and
 * is read by screen readers as "Matchyo".
 */
export function Wordmark({ size = 'sm', className = '' }: WordmarkProps) {
  // Unique per instance: the wordmark renders in both the header and the footer.
  const gradientId = `matchyo-swoosh-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <span
      role="img"
      aria-label="Matchyo"
      className={`inline-block font-logo leading-none font-extrabold tracking-[-0.045em] whitespace-nowrap ${sizes[size]} ${className}`}
    >
      <span aria-hidden="true" className="text-warm-white">
        match
      </span>
      <span aria-hidden="true" className="relative inline-block">
        <span className="bg-linear-to-br from-orange to-coral bg-clip-text pb-[0.12em] text-transparent">
          yo
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 120 28"
          preserveAspectRatio="none"
          className="absolute -bottom-[0.2em] -left-[0.32em] h-[0.3em] w-[1.5em] overflow-visible"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#F15A3A" />
              <stop offset="1" stopColor="#FF6D29" />
            </linearGradient>
          </defs>
          <path
            d="M2 26 C 34 14, 74 6, 118 2 C 80 12, 42 21, 2 26 Z"
            fill={`url(#${gradientId})`}
          />
        </svg>
      </span>
    </span>
  )
}
