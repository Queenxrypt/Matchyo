import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { timeZoneOptionLabel } from '../hackathons/logic'

type TimeZoneSelectProps = {
  label: string
  value: string
  onChange: (timeZone: string) => void
  error?: string
  hint?: string
  disabled?: boolean
  /**
   * Instant the displayed UTC offsets are computed at, so they follow DST rules
   * for the event (defaults to "now").
   */
  at?: Date
}

type ZoneOption = { zone: string; label: string }

/** Quick picks shown first: standalone UTC, then Matchyo's common event zones. */
const COMMON_TIME_ZONES: readonly string[] = [
  'UTC',
  'Africa/Lagos',
  'Europe/London',
  'America/New_York',
]

function supportedTimeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (kind: string) => string[] }
  if (typeof intl.supportedValuesOf === 'function') return intl.supportedValuesOf('timeZone')
  return []
}

/**
 * Searchable time-zone picker for the admin form. The stored value is always the
 * IANA identifier; each option shows a human-readable name with the UTC offset
 * at the reference date (DST-aware), plus the raw identifier for disambiguation.
 *
 * Opening shows only a "Common time zones" section (UTC first); typing searches
 * both the common zones and the full IANA list ("All time zones").
 */
export function TimeZoneSelect({ label, value, onChange, error, hint, disabled, at }: TimeZoneSelectProps) {
  const id = useId()
  const listId = `${id}-listbox`
  const commonHeadingId = `${id}-common-heading`
  const allHeadingId = `${id}-all-heading`
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined
  const activeOptionRef = useRef<HTMLLIElement>(null)

  const commonOptions = useMemo<ZoneOption[]>(
    () => COMMON_TIME_ZONES.map((zone) => ({ zone, label: timeZoneOptionLabel(zone, at) })),
    [at],
  )

  const allOptions = useMemo<ZoneOption[]>(() => {
    // Common zones live in their own section, so they are excluded here — this
    // keeps UTC (and the other quick picks) from appearing twice.
    const list = supportedTimeZones().filter(
      (zone) => !COMMON_TIME_ZONES.includes(zone) && zone !== 'Etc/UTC',
    )
    // A saved identifier outside the browser's list (e.g. an alias) stays selectable.
    if (!COMMON_TIME_ZONES.includes(value) && !list.includes(value)) list.unshift(value)
    return list.map((zone) => ({ zone, label: timeZoneOptionLabel(zone, at) }))
  }, [value, at])

  const labelFor = (zone: string) =>
    commonOptions.find((option) => option.zone === zone)?.label ??
    allOptions.find((option) => option.zone === zone)?.label ??
    zone

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const hasQuery = query.trim() !== ''

  const commonResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commonOptions
    return commonOptions.filter(
      (option) => option.label.toLowerCase().includes(q) || option.zone.toLowerCase().includes(q),
    )
  }, [query, commonOptions])

  const allResults = useMemo(() => {
    const q = query.trim().toLowerCase()
    // "All time zones" is search-driven; opening the field never dumps the list.
    if (!q) return []
    return allOptions.filter(
      (option) => option.label.toLowerCase().includes(q) || option.zone.toLowerCase().includes(q),
    )
  }, [query, allOptions])

  // Flat order of the options currently on screen, for keyboard navigation.
  const visible = useMemo(() => [...commonResults, ...allResults], [commonResults, allResults])

  useEffect(() => {
    if (open) activeOptionRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, open])

  function close() {
    setOpen(false)
    setQuery('')
  }

  function select(zone: string) {
    onChange(zone)
    close()
  }

  /** Commits a query that exactly names a zone (identifier or label) on blur. */
  function commitQuery() {
    const q = query.trim().toLowerCase()
    if (!q) return
    const selectable = [...commonOptions, ...allOptions]
    const match =
      selectable.find((option) => option.zone.toLowerCase() === q) ??
      selectable.find((option) => option.label.toLowerCase() === q)
    if (match && match.zone !== value) onChange(match.zone)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        setActiveIndex(0)
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) => Math.min(Math.max(current + delta, 0), Math.max(visible.length - 1, 0)))
    } else if (event.key === 'Home' && open) {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === 'End' && open) {
      event.preventDefault()
      setActiveIndex(Math.max(visible.length - 1, 0))
    } else if (event.key === 'Enter') {
      if (!open) return
      event.preventDefault()
      const option = visible[activeIndex]
      if (option) select(option.zone)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      close()
    }
  }

  function renderOption(option: ZoneOption, index: number) {
    const active = index === activeIndex
    const selected = option.zone === value
    return (
      <li
        key={option.zone}
        id={`${listId}-option-${index}`}
        ref={active ? activeOptionRef : undefined}
        role="option"
        aria-selected={selected}
        onMouseDown={(event) => {
          event.preventDefault()
          select(option.zone)
        }}
        className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors duration-150 motion-reduce:transition-none ${
          active ? 'bg-warm-white/10' : 'hover:bg-warm-white/[0.06]'
        } ${selected ? 'text-orange' : 'text-warm-white/85'}`}
      >
        <span>{option.label}</span>
        <span className="text-xs text-grey">{option.zone}</span>
      </li>
    )
  }

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-warm-white">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          role="combobox"
          type="text"
          autoComplete="off"
          disabled={disabled}
          value={open ? query : labelFor(value)}
          placeholder="Search city or time zone"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && visible[activeIndex] ? `${listId}-option-${activeIndex}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onFocus={() => {
            if (disabled) return
            setOpen(true)
            setQuery('')
            setActiveIndex(0)
          }}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            commitQuery()
            close()
          }}
          className={`mt-2 block w-full rounded-xl border bg-ink/70 px-4 py-3 text-[0.95rem] text-warm-white placeholder:text-grey/60 transition-colors focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange ${
            error ? 'border-coral' : 'border-warm-white/20 hover:border-warm-white/40'
          }`}
        />
        {open && (
          <ul
            id={listId}
            role="listbox"
            aria-label={`${label} options`}
            className="absolute inset-x-0 top-full z-30 mt-2 max-h-60 overflow-y-auto overscroll-contain rounded-xl border border-warm-white/20 bg-ink py-1 shadow-2xl"
          >
            {commonResults.length > 0 && (
              <li role="presentation">
                <p
                  id={commonHeadingId}
                  className="px-4 pt-2 pb-1 text-xs font-semibold tracking-widest text-grey uppercase"
                >
                  Common time zones
                </p>
                <ul role="group" aria-labelledby={commonHeadingId}>
                  {commonResults.map((option, index) => renderOption(option, index))}
                </ul>
              </li>
            )}
            {allResults.length > 0 && (
              <li role="presentation" className="border-t border-warm-white/10">
                <p
                  id={allHeadingId}
                  className="px-4 pt-2 pb-1 text-xs font-semibold tracking-widest text-grey uppercase"
                >
                  All time zones
                </p>
                <ul role="group" aria-labelledby={allHeadingId}>
                  {allResults.map((option, index) => renderOption(option, commonResults.length + index))}
                </ul>
              </li>
            )}
            {!hasQuery && (
              <li className="border-t border-warm-white/10 px-4 py-2.5 text-xs text-grey" role="presentation">
                Search city or time zone
              </li>
            )}
            {hasQuery && commonResults.length === 0 && allResults.length === 0 && (
              <li className="px-4 py-3 text-sm text-grey" role="presentation">
                No time zones match.
              </li>
            )}
          </ul>
        )}
      </div>
      {hint && !error && (
        <p id={hintId} className="mt-2 text-xs text-grey">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-2 text-xs text-coral">
          {error}
        </p>
      )}
    </div>
  )
}
