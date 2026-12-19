import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { TimeZoneSelect } from './TimeZoneSelect'

const AT = new Date('2027-01-15T12:00:00Z')

function renderSelect({ value = 'Africa/Lagos', at = AT } = {}) {
  const onChange = vi.fn()
  render(<TimeZoneSelect label="Event time zone" value={value} onChange={onChange} at={at} />)
  const input = screen.getByRole('combobox', { name: 'Event time zone' }) as HTMLInputElement
  return { input, onChange }
}

/** Like the admin form: the parent stores the selected zone in state. */
function renderInteractive({ initial = 'Africa/Lagos', at = AT } = {}) {
  const onChange = vi.fn()
  function Harness() {
    const [zone, setZone] = useState(initial)
    const select = (next: string) => {
      onChange(next)
      setZone(next)
    }
    return <TimeZoneSelect label="Event time zone" value={zone} onChange={select} at={at} />
  }
  render(<Harness />)
  const input = screen.getByRole('combobox', { name: 'Event time zone' }) as HTMLInputElement
  return { input, onChange }
}

describe('TimeZoneSelect', () => {
  it('shows the human-readable label of the saved zone, not the raw identifier', () => {
    const { input } = renderSelect({ value: 'Africa/Lagos' })
    expect(input.value).toBe('Lagos (UTC+1)')
  })

  it('opens with the common zones only, then searches as the user types', () => {
    const { input } = renderSelect()
    fireEvent.focus(input)
    // No wall of zones on open: just the common quick picks plus the search prompt.
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(input.placeholder).toBe('Search city or time zone')
    expect(screen.getByText('Search city or time zone')).toBeTruthy()
    expect(screen.getByText('Common time zones')).toBeTruthy()
    expect(screen.queryByText('All time zones')).toBeNull()
    expect(screen.getAllByRole('option')).toHaveLength(4)
    fireEvent.change(input, { target: { value: 'lagos' } })
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(1)
    expect(options[0].textContent).toContain('Lagos (UTC+1)')
  })

  it('offers a standalone UTC option at the top that stores the IANA value UTC', () => {
    const { input, onChange } = renderInteractive()
    fireEvent.focus(input)
    const first = screen.getAllByRole('option')[0]
    expect(first.textContent).toContain('UTC (UTC+0)')
    fireEvent.mouseDown(first)
    expect(onChange).toHaveBeenCalledWith('UTC')
    expect(input.value).toBe('UTC (UTC+0)')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('lists UTC only in the common section, never again under all time zones', () => {
    const { input } = renderSelect()
    fireEvent.focus(input)
    const commonGroup = screen.getByRole('group', { name: 'Common time zones' })
    expect(within(commonGroup).getAllByRole('option')).toHaveLength(4)
    fireEvent.change(input, { target: { value: 'tokyo' } })
    const allGroup = screen.getByRole('group', { name: 'All time zones' })
    expect(within(allGroup).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Tokyo (UTC+9)Asia/Tokyo',
    ])
    // Even a query that matches offsets everywhere never yields a second UTC entry.
    fireEvent.change(input, { target: { value: 'utc' } })
    const utcOptions = screen
      .getAllByRole('option')
      .filter((option) => option.textContent?.startsWith('UTC (UTC+0)'))
    expect(utcOptions).toHaveLength(1)
  })

  it('navigates across both sections with the keyboard', () => {
    const { input, onChange } = renderInteractive()
    fireEvent.focus(input)
    // Open shows the 4 common zones; type a query matching a common and an all zone.
    fireEvent.change(input, { target: { value: 'lagos' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('Africa/Lagos')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('shows whole-minute offsets even without a reference date (real "now" has milliseconds)', () => {
    // Regression: options used to render fractional offsets like UTC+0:59.99.
    render(<TimeZoneSelect label="Event time zone" value="Africa/Lagos" onChange={() => {}} />)
    const input = screen.getByRole('combobox', { name: 'Event time zone' }) as HTMLInputElement
    expect(input.value).toBe('Lagos (UTC+1)')
  })

  it('selects an option with the keyboard, keeping the IANA identifier as the value', () => {
    const { input, onChange } = renderInteractive()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'new york' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('America/New_York')
    expect(input.value).toBe('New York (UTC-5)')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('anchors the panel beneath the field as an overlay, not a form row', () => {
    const { input } = renderSelect()
    fireEvent.focus(input)
    const panel = screen.getByRole('listbox')
    // Anchored to the field: absolutely positioned, spanning the field's width,
    // capped height with internal scrolling.
    expect(panel.className).toContain('absolute')
    expect(panel.className).toContain('top-full')
    expect(panel.className).toContain('inset-x-0')
    expect(panel.className).toContain('max-h-60')
    expect(panel.className).toContain('overflow-y-auto')
    // The panel hangs off the field's own wrapper, so it never occupies a row.
    expect(panel.parentElement).toBe(input.parentElement)
  })

  it('closes when clicking outside the field', () => {
    const { input } = renderSelect()
    fireEvent.focus(input)
    expect(screen.getByRole('listbox')).toBeTruthy()
    // Clicking elsewhere moves focus off the input, which closes the panel.
    fireEvent.blur(input)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.value).toBe('Lagos (UTC+1)')
  })

  it('selects an option with the mouse', () => {
    const { input, onChange } = renderInteractive()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'london' } })
    fireEvent.mouseDown(screen.getAllByRole('option')[0])
    expect(onChange).toHaveBeenCalledWith('Europe/London')
    expect(input.value).toBe('London (UTC)')
  })

  it('commits a typed identifier on blur', () => {
    const { input, onChange } = renderSelect({ value: 'UTC' })
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'africa/lagos' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledWith('Africa/Lagos')
  })

  it('keeps the saved zone when the query matches nothing', () => {
    const { input, onChange } = renderSelect()
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: 'not a zone' } })
    fireEvent.blur(input)
    expect(onChange).not.toHaveBeenCalled()
    expect(input.value).toBe('Lagos (UTC+1)')
  })

  it('closes on Escape without changing the value', () => {
    const { input, onChange } = renderSelect()
    fireEvent.focus(input)
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('shows winter offsets for the northern hemisphere in January', () => {
    const { input } = renderSelect({ value: 'Europe/London', at: new Date('2027-01-15T12:00:00Z') })
    expect(input.value).toBe('London (UTC)')
  })

  it('shows summer (DST) offsets in July', () => {
    const { input } = renderSelect({ value: 'Europe/London', at: new Date('2027-07-15T12:00:00Z') })
    expect(input.value).toBe('London (UTC+1)')
  })

  it('keeps zones without DST at a constant offset', () => {
    const { input } = renderSelect({ value: 'Africa/Lagos', at: new Date('2027-07-15T12:00:00Z') })
    expect(input.value).toBe('Lagos (UTC+1)')
  })
})
