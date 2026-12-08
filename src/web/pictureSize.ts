import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { MAX_PICTURE_SIZE, MIN_PICTURE_SIZE } from '../server/pictureSizeRange.ts'
import { savePictureSize } from './api.ts'

// The size slider: one scale for every picture, so their sizes stay true to each other. Pinching on the trackpad
// moves it instead of zooming the browser page, and the point under your fingers stays where it is.

const SAVE_DELAY_MS = 400
const PINCH_SPEED = 0.01
const LARGEST_PINCH_STEP = 25

type ZoomAnchor = {
  y: number
  scaleBefore: number
  row: Element | null
  rowTop: number
  pictures: PictureAnchor[]
}

// In one row, the picture that stays put sideways, and the point it grows away from or shrinks towards.
type PictureAnchor = { row: Element; picture: Element; x: number; pictureLeft: number }

/** The project's picture size in percent; saved for the project shortly after it stops changing, or on leaving. */
export function usePictureSize(projectSlug: string, savedSize: number): [number, (change: (size: number) => number) => void] {
  const [size, setSize] = useState(savedSize)
  const latestSize = useRef(size)
  const lastSavedSize = useRef(savedSize)
  latestSize.current = size

  const saveSizeIfChanged = useCallback(() => {
    const roundedSize = Math.round(latestSize.current)
    if (roundedSize === lastSavedSize.current) return
    lastSavedSize.current = roundedSize
    savePictureSize(projectSlug, roundedSize).catch(() => {})
  }, [projectSlug])

  useEffect(() => {
    const timer = window.setTimeout(saveSizeIfChanged, SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [size, saveSizeIfChanged])

  // A reload or a jump to the start screen right after moving the slider still saves the new size.
  useEffect(() => {
    window.addEventListener('pagehide', saveSizeIfChanged)
    return () => {
      window.removeEventListener('pagehide', saveSizeIfChanged)
      saveSizeIfChanged()
    }
  }, [saveSizeIfChanged])

  const changeSize = useCallback((change: (size: number) => number) => {
    setSize((previous) => Math.min(MAX_PICTURE_SIZE, Math.max(MIN_PICTURE_SIZE, change(previous))))
  }, [])
  return [size, changeSize]
}

/** Calls back with how much to scale by when you pinch on the trackpad, and stops the browser zooming the page. */
export function usePinch(onPinch: (factor: number, clientX: number, clientY: number) => void): void {
  const latestOnPinch = useRef(onPinch)
  latestOnPinch.current = onPinch

  useEffect(() => {
    let isSafariGesture = false
    let lastGestureScale = 1

    // Chrome and Firefox report a pinch as a wheel event with the Ctrl key down.
    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey) return
      event.preventDefault()
      if (isSafariGesture) return
      const step = Math.max(-LARGEST_PINCH_STEP, Math.min(LARGEST_PINCH_STEP, event.deltaY))
      latestOnPinch.current(Math.exp(-step * PINCH_SPEED), event.clientX, event.clientY)
    }

    // Safari reports it as gesture events with a running scale.
    function onGestureStart(event: Event) {
      event.preventDefault()
      isSafariGesture = true
      lastGestureScale = 1
    }
    function onGestureChange(event: Event) {
      event.preventDefault()
      const gesture = event as Event & { scale: number; clientX: number; clientY: number }
      latestOnPinch.current(gesture.scale / lastGestureScale, gesture.clientX, gesture.clientY)
      lastGestureScale = gesture.scale
    }
    function onGestureEnd(event: Event) {
      event.preventDefault()
      isSafariGesture = false
    }

    window.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('gesturestart', onGestureStart)
    window.addEventListener('gesturechange', onGestureChange)
    window.addEventListener('gestureend', onGestureEnd)
    return () => {
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('gesturestart', onGestureStart)
      window.removeEventListener('gesturechange', onGestureChange)
      window.removeEventListener('gestureend', onGestureEnd)
    }
  }, [])
}

/**
 * Keeps the picture under the pointer (or the top-left corner, for the slider) in place when the scale changes, and
 * the picture at the start of every other row. Call the returned function just before changing the scale.
 */
export function useZoomAnchor(canvasRef: RefObject<HTMLElement | null>, scale: number): (clientX?: number, clientY?: number) => void {
  const renderedScale = useRef(scale)
  const pendingAnchor = useRef<ZoomAnchor | null>(null)

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    const anchor = pendingAnchor.current
    pendingAnchor.current = null
    renderedScale.current = scale
    if (canvas && anchor) keepAnchorInPlace(canvas, anchor, scale / anchor.scaleBefore)
  }, [canvasRef, scale])

  return useCallback(
    (clientX?: number, clientY?: number) => {
      const canvas = canvasRef.current
      const layoutHasNotCaughtUp = pendingAnchor.current !== null
      if (!canvas || layoutHasNotCaughtUp) return
      pendingAnchor.current = measureAnchor(canvas, renderedScale.current, clientX, clientY)
    },
    [canvasRef],
  )
}

function measureAnchor(canvas: HTMLElement, scale: number, clientX?: number, clientY?: number): ZoomAnchor {
  const box = canvas.getBoundingClientRect()
  const y = clientY === undefined ? 0 : clientY - box.top
  const row = findRowAt(canvas, box.top + y)
  const rows = Array.from(canvas.querySelectorAll('.row'))
  const pictures = rows.map((eachRow) => measurePictureAnchor(eachRow, clientX, clientY)).filter((anchor) => anchor !== null)
  return { y, scaleBefore: scale, row, rowTop: row ? picturesTopIn(row, box) : 0, pictures }
}

// The row under the pointer keeps the picture under the pointer in place; every other row keeps the picture at its left
// edge, so each row goes on showing what it showed.
function measurePictureAnchor(row: Element, clientX?: number, clientY?: number): PictureAnchor | null {
  const rowBox = row.getBoundingClientRect()
  const rowIsUnderPointer = clientX !== undefined && clientY !== undefined && rowBox.top <= clientY && clientY < rowBox.bottom
  const x = rowIsUnderPointer ? clientX : rowBox.left
  const picture = findLastPictureStartingBefore(row, x)
  return picture ? { row, picture, x, pictureLeft: picture.getBoundingClientRect().left } : null
}

// Rows grow from their top edge and pictures from their left edge, so scrolling by how far an anchor point moved puts
// it back: the canvas scrolls down to keep the row in place, and each row scrolls sideways to keep its picture.
function keepAnchorInPlace(canvas: HTMLElement, anchor: ZoomAnchor, ratio: number): void {
  const box = canvas.getBoundingClientRect()
  if (anchor.row?.isConnected) {
    const rowTopNow = picturesTopIn(anchor.row, box)
    const pointerIsOnRow = anchor.y >= anchor.rowTop
    const rowTopWanted = pointerIsOnRow ? anchor.y - (anchor.y - anchor.rowTop) * ratio : anchor.rowTop
    canvas.scrollTop += rowTopNow - rowTopWanted
  }
  for (const { row, picture, x, pictureLeft } of anchor.pictures) {
    if (!picture.isConnected) continue
    const pictureLeftNow = picture.getBoundingClientRect().left
    const pictureLeftWanted = x - (x - pictureLeft) * ratio
    row.scrollLeft += pictureLeftNow - pictureLeftWanted
  }
}

// Where the pictures of a row start: below their labels, which keep their size.
function picturesTopIn(row: Element, box: DOMRect): number {
  const firstPicture = row.querySelector('img') ?? row
  return firstPicture.getBoundingClientRect().top - box.top
}

function findRowAt(canvas: HTMLElement, clientY: number): Element | null {
  const groups = Array.from(canvas.querySelectorAll('.group'))
  const groupAtPointer = groups.find((group) => {
    const bounds = group.getBoundingClientRect()
    return bounds.top <= clientY && clientY < bounds.bottom
  })
  const firstGroupBelow = groups.find((group) => group.getBoundingClientRect().top > clientY)
  return (groupAtPointer ?? firstGroupBelow)?.querySelector('.row') ?? null
}

function findLastPictureStartingBefore(row: Element, clientX: number): Element | null {
  const pictures = Array.from(row.children)
  return pictures.findLast((picture) => picture.getBoundingClientRect().left <= clientX) ?? null
}
