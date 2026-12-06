import { useEffect } from 'react'
import { tellScreenwallTabClosed, tellScreenwallTabIsOpen } from './api.ts'

// Screenwall stops by itself once no tab has it open. While this tab is open, also in the background, it checks in
// every half minute, and it says goodbye as it closes, so closing the last tab stops Screenwall within seconds. An
// older Screenwall that doesn't know about tabs just answers "not found", which changes nothing here.

const CHECK_IN_EVERY_MS = 30_000
const TAB_ID = makeTabId()

/** Keeps Screenwall running while this tab is open. */
export function useTabCheckIns(): void {
  useEffect(() => {
    const checkIn = () => tellScreenwallTabIsOpen(TAB_ID).catch(() => {})
    const sayGoodbye = () => tellScreenwallTabClosed(TAB_ID).catch(() => {})
    // A page the browser kept for its Back button comes back without loading again, so it checks in once more.
    const checkInWhenBackFromCache = (event: PageTransitionEvent) => {
      if (event.persisted) checkIn()
    }

    checkIn()
    const checkIns = setInterval(checkIn, CHECK_IN_EVERY_MS)
    window.addEventListener('pagehide', sayGoodbye)
    window.addEventListener('pageshow', checkInWhenBackFromCache)
    return () => {
      clearInterval(checkIns)
      window.removeEventListener('pagehide', sayGoodbye)
      window.removeEventListener('pageshow', checkInWhenBackFromCache)
    }
  }, [])
}

// Random enough to tell a handful of tabs apart.
function makeTabId(): string {
  const randomPart = Math.random().toString(36).slice(2, 10)
  return randomPart + Date.now().toString(36)
}
