import { useEffect, useState } from 'react'

// "Made 5 minutes ago": how fresh a page's pictures are.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December']

/** "just now", "5 minutes ago", "3 hours ago", "yesterday at 18:40", "4 days ago", "on 12 November". */
export function formatTimeAgo(time: number, now: number): string {
  const elapsed = now - time
  if (elapsed < MINUTE) return 'just now'
  if (elapsed < HOUR) return countAgo(Math.floor(elapsed / MINUTE), 'minute')

  const daysApart = calendarDaysBetween(time, now)
  const date = new Date(time)
  if (daysApart === 0) return countAgo(Math.floor(elapsed / HOUR), 'hour')
  if (daysApart === 1) return `yesterday at ${hoursAndMinutes(date)}`
  if (daysApart < 7) return countAgo(daysApart, 'day')
  const isThisYear = date.getFullYear() === new Date(now).getFullYear()
  const dayAndMonth = `${date.getDate()} ${MONTHS[date.getMonth()]}`
  return isThisYear ? `on ${dayAndMonth}` : `on ${dayAndMonth} ${date.getFullYear()}`
}

/** The current time, refreshed every half minute so "5 minutes ago" keeps itself up to date. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

function countAgo(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`
}

function calendarDaysBetween(earlier: number, later: number): number {
  return Math.round((startOfDay(later) - startOfDay(earlier)) / DAY)
}

function startOfDay(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function hoursAndMinutes(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
