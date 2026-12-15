// Node's timers keep counting while the computer sleeps, so a plain timer set before a long sleep runs out the moment
// the computer wakes, before any tab gets to check in. This one waits in short steps instead. A step that ends long
// after it should have means the computer slept, and then the wait starts over.

const STEP_MS = 5_000
const SLEEP_SHOWS_AS_DELAY_OVER_MS = 10_000

/** A wait that can be called off. */
export type AwakeTimer = { stop(): void }

/** Calls `onDone` after `waitMs` in a row with the computer awake. Waking from sleep starts the wait over. */
export function startAwakeTimer(onDone: () => void, waitMs: number): AwakeTimer {
  let stepTimer: NodeJS.Timeout
  waitFor(waitMs)
  return { stop: () => clearTimeout(stepTimer) }

  function waitFor(leftMs: number): void {
    const stepMs = Math.min(leftMs, STEP_MS)
    const stepStartedAt = Date.now()
    stepTimer = setTimeout(() => {
      const delayMs = Date.now() - stepStartedAt - stepMs
      const hasSlept = delayMs > SLEEP_SHOWS_AS_DELAY_OVER_MS
      const leftAfterStepMs = hasSlept ? waitMs : leftMs - stepMs
      if (leftAfterStepMs > 0) waitFor(leftAfterStepMs)
      else onDone()
    }, stepMs)
  }
}
