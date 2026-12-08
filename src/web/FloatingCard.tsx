import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { isTypingIn } from './keys.ts'
import { isPlainLeftClick } from './router.ts'

// The card a comment opens in, floating beside its pin or button, and how a click away or Esc closes it.

/** Where a floating card sits in the window. */
type CardPosition = { left: number; top: number }

/** Which side of its pin or button a floating card is on. */
type CardSide = 'right' | 'left' | 'below'

/** Where a floating card sits, and on which side of its pin or button. */
type CardPlacement = CardPosition & { side: CardSide }

/** A box in the window, like a pin's. */
type Box = { left: number; right: number; top: number; bottom: number }

const CARD_GAP = 12
const WINDOW_MARGIN = 12
const FRAMES_STILL_TO_LAND = 3
const LONGEST_WAIT_TO_LAND_MS = 1_200

/** A card that floats beside a pin or button, on whichever side has room, and follows it as the page scrolls. */
export function FloatingCard(props: {
  anchorSelector: string
  className?: string
  /** Called on a click outside the card or on Esc; without it, whatever holds the card handles both. */
  onDismiss?: () => void
  children: ReactNode
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const position = useFloatingPosition(cardRef, props.anchorSelector)
  // A click on a pin opens that pin's card instead, and one on the card's own button, in the comments panel or on the
  // Comments button leaves the card open.
  const isOnCardOrCommentControls = (target: Element) => {
    const isInsideCard = cardRef.current?.contains(target) ?? false
    const commentControls = `.comment-pin, [data-keeps-comment-open], ${props.anchorSelector}`
    return isInsideCard || target.closest(commentControls) !== null
  }
  useDismissal(isOnCardOrCommentControls, props.onDismiss)
  const className = ['comment-card', 'floating', props.className].filter(Boolean).join(' ')
  return (
    <div ref={cardRef} className={className} style={position} role="dialog" aria-label="Comment">
      {props.children}
    </div>
  )
}

/**
 * Calls onDismiss on a press anywhere `isInside` says no to, and on Esc outside a text box. A press on a picture only
 * dismisses, so dismissing never opens a picture large as well; the next click does. Without onDismiss it does nothing.
 */
export function useDismissal(isInside: (target: Element) => boolean, onDismiss: (() => void) | undefined): void {
  const latestIsInside = useRef(isInside)
  const latestOnDismiss = useRef(onDismiss)
  latestIsInside.current = isInside
  latestOnDismiss.current = onDismiss
  const isActive = onDismiss !== undefined
  useEffect(() => {
    if (!isActive) return
    const answerPointerDown = (event: PointerEvent) => {
      const target = event.target as Element
      const dismiss = latestOnDismiss.current
      if (!dismiss || latestIsInside.current(target)) return
      const wouldOpenPicture = isPlainLeftClick(event) && target.closest('a.picture') !== null
      if (wouldOpenPicture) swallowClickEndingThisPress()
      dismiss()
    }
    const answerKey = (event: KeyboardEvent) => {
      const isEscape = event.key === 'Escape' && !event.defaultPrevented
      if (isEscape && !isTypingIn(event.target)) latestOnDismiss.current?.()
    }
    document.addEventListener('pointerdown', answerPointerDown)
    document.addEventListener('keydown', answerKey)
    return () => {
      document.removeEventListener('pointerdown', answerPointerDown)
      document.removeEventListener('keydown', answerKey)
    }
  }, [isActive])
}

// Placed again after every render, since a reload can move the pin without anything scrolling, and whenever
// something scrolls, the window, the card or what the pin sits on changes size, or something animates. It shows once
// its pin has landed, like one the page scrolls to, and from then on keeps to its side while that side has room.
function useFloatingPosition(cardRef: RefObject<HTMLElement | null>, anchorSelector: string): CSSProperties {
  const [position, setPosition] = useState<CardPosition | null>(null)
  const hasLanded = useHasAnchorLanded(anchorSelector)
  const sideShown = useRef<CardSide | null>(null)

  const placeCardNow = useCallback(() => {
    const card = cardRef.current
    if (!card) return
    // Until the pin lands, the side is picked afresh, so the card shows on the best side for where the pin ends up.
    const keptSide = hasLanded ? sideShown.current : null
    const placement = positionBeside(card, document.querySelector(anchorSelector), keptSide)
    sideShown.current = placement.side
    const nextPosition = { left: placement.left, top: placement.top }
    setPosition((previous) => (isSamePosition(previous, nextPosition) ? previous : nextPosition))
  }, [cardRef, anchorSelector, hasLanded])

  useLayoutEffect(placeCardNow)

  useEffect(() => {
    let frame = 0
    const placeCardSoon = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(placeCardNow)
    }
    // A pinch resizes the picture under a pin without scrolling anything, so the pin's surroundings are watched too.
    const observer = new ResizeObserver(placeCardSoon)
    const anchorSurroundings = document.querySelector(anchorSelector)?.parentElement
    if (cardRef.current) observer.observe(cardRef.current)
    if (anchorSurroundings) observer.observe(anchorSurroundings)
    window.addEventListener('scroll', placeCardSoon, true)
    window.addEventListener('resize', placeCardSoon)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', placeCardSoon, true)
      window.removeEventListener('resize', placeCardSoon)
    }
  }, [cardRef, anchorSelector, placeCardNow])

  // A pin can be in flight, like on a picture growing out of its tile, so the card follows it until it lands.
  useEffect(() => {
    let frame = 0
    const followWhileAnimating = () => {
      placeCardNow()
      if (isAnythingAnimating()) frame = requestAnimationFrame(followWhileAnimating)
    }
    if (isAnythingAnimating()) frame = requestAnimationFrame(followWhileAnimating)
    return () => cancelAnimationFrame(frame)
  })

  // Until its pin lands, the card is see-through rather than hidden, so its text box can take focus as it appears. It
  // fades in when it shows but goes at once, so it never fades out with the next comment already in it.
  if (position === null || !hasLanded) {
    return { ...(position ?? { left: 0, top: 0 }), opacity: 0, pointerEvents: 'none', transition: 'none' }
  }
  return position
}

// A pin has landed once it stays put for a few frames, like one the page has finished scrolling to; a pin that pulses
// or grows on hover stays put, as its own scaling doesn't count. One that never settles counts as landed after a while.
function useHasAnchorLanded(anchorSelector: string): boolean {
  const [landedSelector, setLandedSelector] = useState<string | null>(null)
  useEffect(() => {
    let frame = 0
    let boxBefore: Box | null = null
    let framesStill = 0
    const timer = setTimeout(() => land(), LONGEST_WAIT_TO_LAND_MS)
    function land() {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      setLandedSelector(anchorSelector)
    }
    const watchAnchor = () => {
      const anchor = document.querySelector(anchorSelector)
      const box = anchor ? measureWithoutOwnScale(anchor) : null
      framesStill = isSameBox(boxBefore, box) ? framesStill + 1 : 0
      boxBefore = box
      if (framesStill >= FRAMES_STILL_TO_LAND) land()
      else frame = requestAnimationFrame(watchAnchor)
    }
    frame = requestAnimationFrame(watchAnchor)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [anchorSelector])
  return landedSelector === anchorSelector
}

// Only animations that end count, or an endless one would keep a card following forever.
function isAnythingAnimating(): boolean {
  return document.getAnimations().some((animation) => {
    const isEndless = animation.effect?.getComputedTiming().endTime === Infinity
    return animation.playState === 'running' && !isEndless
  })
}

// Beside the anchor on the side the card is already on while that side has room, else on the right if it fits, else on
// the left, else below it; always inside the window and, on the page, clear of the comments panel. The large view lies
// over the panel, so a card there has the whole window.
function positionBeside(card: HTMLElement, anchor: Element | null, keptSide: CardSide | null): CardPlacement {
  const width = card.offsetWidth
  const height = card.offsetHeight
  const isOverLargeView = card.closest('.large-view') !== null
  const panel = isOverLargeView ? null : document.querySelector('.comments-panel')
  const rightEdge = panel ? panel.getBoundingClientRect().left : window.innerWidth
  const rightLimit = rightEdge - WINDOW_MARGIN - width
  const bottomLimit = window.innerHeight - WINDOW_MARGIN - height
  if (!anchor) {
    const top = Math.max(WINDOW_MARGIN, bottomLimit / 2)
    return { left: Math.round(rightLimit / 2), top: Math.round(top), side: 'below' }
  }

  const box = measureWithoutOwnScale(anchor)
  const leftWhenOnRight = box.right + CARD_GAP
  const leftWhenOnLeft = box.left - CARD_GAP - width
  const side = pickSide(keptSide, leftWhenOnRight <= rightLimit, leftWhenOnLeft >= WINDOW_MARGIN)
  const leftOnSide = { right: leftWhenOnRight, left: leftWhenOnLeft, below: clamp(box.left, WINDOW_MARGIN, rightLimit) }
  const topWanted = side === 'below' ? box.bottom + CARD_GAP : box.top - CARD_GAP
  return { left: Math.round(leftOnSide[side]), top: Math.round(clamp(topWanted, WINDOW_MARGIN, bottomLimit)), side }
}

// The side the card is on wins while it has room, so a pin at the edge of the room can't flip the card back and forth.
function pickSide(keptSide: CardSide | null, fitsOnRight: boolean, fitsOnLeft: boolean): CardSide {
  if (keptSide === 'left' && fitsOnLeft) return 'left'
  if (fitsOnRight) return 'right'
  return fitsOnLeft ? 'left' : 'below'
}

// A pin's box without its own scaling, so a pin that pulses or grows on hover doesn't move its card.
function measureWithoutOwnScale(anchor: Element): Box {
  const box = anchor.getBoundingClientRect()
  const ownScale = Number.parseFloat(getComputedStyle(anchor).scale) || 1
  const centerX = box.left + box.width / 2
  const centerY = box.top + box.height / 2
  const halfWidth = box.width / ownScale / 2
  const halfHeight = box.height / ownScale / 2
  const [left, right] = [centerX - halfWidth, centerX + halfWidth]
  const [top, bottom] = [centerY - halfHeight, centerY + halfHeight]
  return { left, right, top, bottom }
}

function isSameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5
}

function isSamePosition(a: CardPosition | null, b: CardPosition): boolean {
  return a !== null && a.left === b.left && a.top === b.top
}

// The click that ends this press does nothing. A press that ends in a drag brings no click, so once the press is over
// the next click is left alone.
function swallowClickEndingThisPress(): void {
  const swallowClick = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const stopSwallowingSoon = () => setTimeout(() => document.removeEventListener('click', swallowClick, true))
  document.addEventListener('click', swallowClick, { capture: true, once: true })
  document.addEventListener('pointerup', stopSwallowingSoon, { capture: true, once: true })
  document.addEventListener('pointercancel', stopSwallowingSoon, { capture: true, once: true })
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
