// Screenwall stops by itself once no tab has it open, so it never runs forgotten, on old code, for days. Each tab
// checks in while it's open, also in the background, and says goodbye as it closes. A tab that goes quiet for a while,
// like one the browser put to sleep, counts as closed. Time the computer sleeps doesn't count as quiet: every wait
// starts over when it wakes.

import { startAwakeTimer } from './awakeTimer.ts'
import type { AwakeTimer } from './awakeTimer.ts'

/** How long Screenwall waits before it stops: after the last tab closes, for a quiet tab, and for a first tab. */
export type TabWaits = { afterLastTabClosedMs: number; quietTabMs: number; firstTabMs: number }

/** The tabs that have Screenwall open, which call `onNoTabOpen` once none is left. */
export type OpenTabs = {
  /** A tab is on its way, like one the command just opened: Screenwall waits for it as for a first tab. */
  expectTab(): void
  tabCheckedIn(tabId: string): void
  tabClosed(tabId: string): void
  stopWatching(): void
}

// A reload says goodbye a moment before the new page checks in. A background tab may only get to check in once a
// minute, and may miss a few while the browser is busy or just back from sleep, so a quiet tab gets ten. A tab the
// command opens can take a while, when the browser has to start first.
export const DEFAULT_TAB_WAITS: TabWaits = { afterLastTabClosedMs: 5_000, quietTabMs: 600_000, firstTabMs: 120_000 }

/** Starts waiting for a first tab straight away. */
export function watchOpenTabs(onNoTabOpen: () => void, waits: TabWaits = DEFAULT_TAB_WAITS): OpenTabs {
  const quietTimers = new Map<string, AwakeTimer>()
  let stopTimer: AwakeTimer | undefined
  stopAfter(waits.firstTabMs)

  return {
    expectTab() {
      if (!isAnyTabOpen()) stopAfter(waits.firstTabMs)
    },
    tabCheckedIn(tabId) {
      stopTimer?.stop()
      quietTimers.get(tabId)?.stop()
      quietTimers.set(tabId, startAwakeTimer(() => forgetQuietTab(tabId), waits.quietTabMs))
    },
    tabClosed(tabId) {
      if (!quietTimers.has(tabId)) return
      forgetTab(tabId)
      if (!isAnyTabOpen()) stopAfter(waits.afterLastTabClosedMs)
    },
    stopWatching() {
      stopTimer?.stop()
      quietTimers.forEach((timer) => timer.stop())
      quietTimers.clear()
    },
  }

  // It has been quiet for long already, so if it was the last tab, Screenwall stops now.
  function forgetQuietTab(tabId: string): void {
    forgetTab(tabId)
    if (!isAnyTabOpen()) onNoTabOpen()
  }

  function forgetTab(tabId: string): void {
    quietTimers.get(tabId)?.stop()
    quietTimers.delete(tabId)
  }

  function isAnyTabOpen(): boolean {
    return quietTimers.size > 0
  }

  function stopAfter(waitMs: number): void {
    stopTimer?.stop()
    stopTimer = startAwakeTimer(onNoTabOpen, waitMs)
  }
}
