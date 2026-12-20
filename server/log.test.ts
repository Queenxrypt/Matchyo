import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorName, logEvent } from './log'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('logEvent', () => {
  it('writes one JSON line with the event and defined fields only', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logEvent('fireworks_extraction_failed', { endpoint: 'interview/extract', kind: 'truncated', status: 200, skipped: undefined })
    expect(warn).toHaveBeenCalledTimes(1)
    const line = warn.mock.calls[0][0] as string
    expect(JSON.parse(line)).toEqual({
      event: 'fireworks_extraction_failed',
      endpoint: 'interview/extract',
      kind: 'truncated',
      status: 200,
    })
  })
})

describe('errorName', () => {
  it('returns the error class name and never the message', () => {
    expect(errorName(new TypeError('secret detail'))).toBe('TypeError')
    expect(errorName('not an error')).toBe('UnknownError')
  })
})
