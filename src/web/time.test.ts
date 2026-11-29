import { describe, expect, it } from 'vitest'
import { formatTimeAgo } from './time.ts'

const now = new Date(2026, 10, 29, 14, 30).getTime()

function at(year: number, month: number, day: number, hours: number, minutes: number): number {
  return new Date(year, month - 1, day, hours, minutes).getTime()
}

describe('formatTimeAgo', () => {
  it('says "just now" for the last minute, and for times a little ahead', () => {
    expect(formatTimeAgo(now - 20_000, now)).toBe('just now')
    expect(formatTimeAgo(now + 5_000, now)).toBe('just now')
  })

  it('counts minutes, then hours on the same day', () => {
    expect(formatTimeAgo(now - 60_000, now)).toBe('1 minute ago')
    expect(formatTimeAgo(now - 5 * 60_000, now)).toBe('5 minutes ago')
    expect(formatTimeAgo(at(2026, 11, 29, 12, 0), now)).toBe('2 hours ago')
  })

  it('says yesterday with the time, then days, then the date', () => {
    expect(formatTimeAgo(at(2026, 11, 28, 18, 40), now)).toBe('yesterday at 18:40')
    expect(formatTimeAgo(at(2026, 11, 28, 9, 5), now)).toBe('yesterday at 09:05')
    expect(formatTimeAgo(at(2026, 11, 25, 10, 0), now)).toBe('4 days ago')
    expect(formatTimeAgo(at(2026, 11, 12, 10, 0), now)).toBe('on 12 November')
    expect(formatTimeAgo(at(2025, 3, 2, 10, 0), now)).toBe('on 2 March 2025')
  })
})
