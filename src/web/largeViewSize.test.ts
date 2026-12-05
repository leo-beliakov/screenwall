import { describe, expect, it } from 'vitest'
import { keepWithinLimits, openingScale, scaleToFitWhole, zoomLimits } from './largeViewSize.ts'
import type { Size } from './largeViewSize.ts'

// The room a 1440 by 900 window leaves for the picture.
const room: Size = { width: 1256, height: 804 }
const screen: Size = { width: 1078, height: 2399 }
const longScreen: Size = { width: 1078, height: 6239 }
const phoneApp: Size[] = [screen, screen, screen, longScreen, { width: 1078, height: 2992 }]

describe('scaleToFitWhole', () => {
  it('is held back by whichever side runs out of room first', () => {
    expect(scaleToFitWhole({ width: 2512, height: 804 }, room)).toBe(0.5)
    expect(scaleToFitWhole({ width: 1256, height: 3216 }, room)).toBe(0.25)
  })

  it('makes a small picture bigger, to fill the room', () => {
    expect(scaleToFitWhole({ width: 628, height: 201 }, room)).toBe(2)
  })
})

describe('openingScale', () => {
  it('shows all of an ordinary screen', () => {
    expect(openingScale(screen, room, phoneApp)).toBe(804 / 2399)
  })

  it('opens a long screen at the size of the ordinary ones, to scroll down', () => {
    expect(openingScale(longScreen, room, phoneApp)).toBe(804 / 2399)
  })

  it('shrinks a slightly longer screen a little, to show all of it', () => {
    expect(openingScale({ width: 1078, height: 2992 }, room, phoneApp)).toBe(804 / 2992)
  })

  it('takes the shorter of two pictures as the usual one', () => {
    expect(openingScale(longScreen, room, [screen, longScreen])).toBe(804 / 2399)
  })

  it('compares only pictures of the same width', () => {
    const macWindow: Size = { width: 1360, height: 900 }
    expect(openingScale(longScreen, room, [macWindow, macWindow, longScreen])).toBe(804 / 6239)
  })

  it('shows all of a picture that is the only one of its width', () => {
    expect(openingScale(longScreen, room, [])).toBe(804 / 6239)
  })

  it('shows all of a taller picture when its width, not its height, is what runs out of room', () => {
    const narrowRoom: Size = { width: 400, height: 2000 }
    const wideWindow: Size = { width: 1600, height: 1000 }
    const tallerWindow: Size = { width: 1600, height: 2000 }
    expect(openingScale(tallerWindow, narrowRoom, [wideWindow, wideWindow, tallerWindow])).toBe(0.25)
  })
})

describe('zoomLimits', () => {
  it('lets a long screen go from all of it in sight up to its own size', () => {
    const opening = openingScale(longScreen, room, phoneApp)
    expect(zoomLimits(longScreen, room, opening)).toEqual({ smallest: 804 / 6239, largest: 1 })
  })

  it('lets a small picture, opened bigger than it is, go back down to its own size', () => {
    const dialog: Size = { width: 628, height: 201 }
    expect(zoomLimits(dialog, room, 2)).toEqual({ smallest: 1, largest: 2 })
  })
})

describe('keepWithinLimits', () => {
  it('stops at either end', () => {
    const limits = { smallest: 0.2, largest: 1 }
    expect(keepWithinLimits(0.1, limits)).toBe(0.2)
    expect(keepWithinLimits(0.5, limits)).toBe(0.5)
    expect(keepWithinLimits(3, limits)).toBe(1)
  })
})
