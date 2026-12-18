import type { ReactNode } from 'react'

type FeatureTileProps = {
  icon: ReactNode
  title: string
  description: string
}

export function FeatureTile({ icon, title, description }: FeatureTileProps) {
  return (
    <li className="flex items-center gap-5 sm:flex-col sm:gap-0 sm:text-center">
      <div className="flex size-18 shrink-0 items-center justify-center rounded-2xl border border-burgundy/70 bg-linear-to-b from-[#2a1416] to-[#1a1012] text-orange shadow-[inset_0_1px_0_rgb(255_226_210/0.06),0_10px_30px_-10px_rgb(0_0_0/0.6)] sm:size-24 sm:rounded-3xl">
        {icon}
      </div>
      <div className="sm:mt-5">
        <h3 className="text-xl font-semibold text-warm-white">{title}</h3>
        <p className="mt-1 text-[0.95rem] leading-snug text-grey">{description}</p>
      </div>
    </li>
  )
}

const iconProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  className: 'size-9 sm:size-11',
}

export function BoltIcon() {
  return (
    <svg {...iconProps}>
      <path d="M13.5 2.5 4.5 13.5h6.5l-1 8 9-11h-6.5l1-8Z" />
    </svg>
  )
}

export function PeopleIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20.5a6.5 6.5 0 0 1 13 0" />
      <path d="M15.5 4.6a3.5 3.5 0 0 1 0 6.8" />
      <path d="M17.5 14.2a6.5 6.5 0 0 1 4 6.3" />
    </svg>
  )
}

export function LayersIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 3 2.5 8 12 13l9.5-5L12 3Z" />
      <path d="m2.5 12.5 9.5 5 9.5-5" />
      <path d="m2.5 17 9.5 5 9.5-5" />
    </svg>
  )
}
