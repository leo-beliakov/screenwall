import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { startAwakeTimer } from './awakeTimer.ts'

const HOUR_MS = 3_600_000

let onDone: Mock<() => void>

beforeEach(() => {
  vi.useFakeTimers()
  onDone = vi.fn<() => void>()
})

afterEach(() => {
  vi.useRealTimers()
})

// The clock moves on while no timer runs, which is what a sleep looks like to Node.
function sleepFor(ms: number): void {
  vi.setSystemTime(Date.now() + ms)
}

describe('waiting while the computer is awake', () => {
  it('is done after the whole wait, and only once', () => {
    startAwakeTimer(onDone, 60_000)

    vi.advanceTimersByTime(59_999)
    expect(onDone).not.toHaveBeenCalled()
    vi.advanceTimersByTime(HOUR_MS)
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('is done after a wait shorter than one step', () => {
    startAwakeTimer(onDone, 20)

    vi.advanceTimersByTime(19)
    expect(onDone).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('is never done once it’s stopped', () => {
    const timer = startAwakeTimer(onDone, 60_000)
    vi.advanceTimersByTime(30_000)
    timer.stop()

    vi.advanceTimersByTime(HOUR_MS)
    expect(onDone).not.toHaveBeenCalled()
  })
})

describe('waking from sleep', () => {
  it('starts the wait over, however long the sleep was', () => {
    startAwakeTimer(onDone, 60_000)
    vi.advanceTimersByTime(50_000)
    sleepFor(3 * HOUR_MS)

    vi.advanceTimersByTime(59_999)
    expect(onDone).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5_001)
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('starts the wait over after each of several sleeps', () => {
    startAwakeTimer(onDone, 60_000)

    for (let sleep = 0; sleep < 5; sleep++) {
      vi.advanceTimersByTime(40_000)
      sleepFor(HOUR_MS)
    }
    expect(onDone).not.toHaveBeenCalled()
  })
})
