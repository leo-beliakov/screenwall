import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { watchOpenTabs } from './openTabs.ts'
import type { OpenTabs } from './openTabs.ts'

const WAITS = { afterLastTabClosedMs: 5_000, quietTabMs: 600_000, firstTabMs: 120_000 }
const HOUR_MS = 3_600_000

let tabs: OpenTabs
let onNoTabOpen: Mock<() => void>

beforeEach(() => {
  vi.useFakeTimers()
  onNoTabOpen = vi.fn<() => void>()
  tabs = watchOpenTabs(onNoTabOpen, WAITS)
})

afterEach(() => {
  tabs.stopWatching()
  vi.useRealTimers()
})

describe('stopping once no tab is open', () => {
  it('stops a few seconds after the last tab closes', () => {
    tabs.tabCheckedIn('tab-one')
    tabs.tabClosed('tab-one')

    vi.advanceTimersByTime(4_999)
    expect(onNoTabOpen).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onNoTabOpen).toHaveBeenCalledOnce()
  })

  it('keeps running through a reload, which closes the tab a moment before the new page checks in', () => {
    tabs.tabCheckedIn('before-reload')
    tabs.tabClosed('before-reload')
    vi.advanceTimersByTime(800)
    tabs.tabCheckedIn('after-reload')

    vi.advanceTimersByTime(60_000)
    expect(onNoTabOpen).not.toHaveBeenCalled()
  })

  it('keeps running while another tab is open, even one in the background that checks in once a minute', () => {
    tabs.tabCheckedIn('in-front')
    tabs.tabCheckedIn('in-background')
    tabs.tabClosed('in-front')

    for (let minute = 0; minute < 10; minute++) {
      vi.advanceTimersByTime(60_000)
      tabs.tabCheckedIn('in-background')
    }
    expect(onNoTabOpen).not.toHaveBeenCalled()
  })

  it('counts a tab that says nothing for ten minutes as closed, like one the browser put to sleep', () => {
    tabs.tabCheckedIn('asleep')

    vi.advanceTimersByTime(599_999)
    expect(onNoTabOpen).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onNoTabOpen).toHaveBeenCalledOnce()
  })

  it('keeps running when the computer wakes from a long sleep, and gives a quiet tab ten minutes again', () => {
    tabs.tabCheckedIn('open-through-the-sleep')
    vi.advanceTimersByTime(60_000)
    vi.setSystemTime(Date.now() + 3 * HOUR_MS)

    vi.advanceTimersByTime(599_999)
    expect(onNoTabOpen).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5_001)
    expect(onNoTabOpen).toHaveBeenCalledOnce()
  })

  it('takes no notice of a goodbye from a tab it doesn’t know', () => {
    tabs.tabCheckedIn('open')
    tabs.tabClosed('unknown')

    vi.advanceTimersByTime(60_000)
    expect(onNoTabOpen).not.toHaveBeenCalled()
  })
})

describe('waiting for a first tab', () => {
  it('stops after two minutes if no tab ever opens', () => {
    vi.advanceTimersByTime(119_999)
    expect(onNoTabOpen).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onNoTabOpen).toHaveBeenCalledOnce()
  })

  it('waits for a tab on its way as for a first tab, after the last one closed', () => {
    tabs.tabCheckedIn('closed-just-now')
    tabs.tabClosed('closed-just-now')
    vi.advanceTimersByTime(4_000)
    tabs.expectTab()

    vi.advanceTimersByTime(119_000)
    expect(onNoTabOpen).not.toHaveBeenCalled()
    tabs.tabCheckedIn('opened-by-the-command')
    vi.advanceTimersByTime(60_000)
    expect(onNoTabOpen).not.toHaveBeenCalled()
  })
})
