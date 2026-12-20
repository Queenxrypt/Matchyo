import { describe, expect, it } from 'vitest'
import { allowRequest } from './rateLimit'

describe('allowRequest', () => {
  it('allows up to 30 requests per minute per key, then refuses', () => {
    const key = 'user-a'
    const start = 1_000_000
    for (let i = 0; i < 30; i++) {
      expect(allowRequest(key, start + i)).toBe(true)
    }
    expect(allowRequest(key, start + 30)).toBe(false)
    // Other users are unaffected.
    expect(allowRequest('user-b', start + 30)).toBe(true)
  })

  it('allows again once the window slides past the oldest requests', () => {
    const key = 'user-c'
    const start = 2_000_000
    for (let i = 0; i < 30; i++) allowRequest(key, start + i)
    expect(allowRequest(key, start + 100)).toBe(false)
    expect(allowRequest(key, start + 61_000)).toBe(true)
  })
})
