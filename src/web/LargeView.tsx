import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { pictureFileAddress, startComment } from './api.ts'
import type { CommentSpot, Group, Page, Picture, ProjectData } from './api.ts'
import {
  CommentCard,
  CommentIcon,
  FloatingCard,
  isTypingIn,
  NewCommentCard,
  PicturePins,
  pinSelector,
} from './Comments.tsx'
import { useCommentsOnScreen } from './commentsOnScreen.ts'
import { commentsOnPicture, commentsWithPins } from './commentsOnWall.ts'
import { useCopyButton } from './copyText.ts'
import { playClosing, playOpening, playStep } from './largeViewMotion.ts'
import { keepWithinLimits, openingScale, zoomLimits } from './largeViewSize.ts'
import type { Size, ZoomLimits } from './largeViewSize.ts'
import { findPictureTile, pictureAddress } from './PageCanvas.tsx'
import { usePinch } from './pictureSize.ts'
import { addressOf, historyState, navigate } from './router.ts'

// A picture open large over the page, as big as fits the window; a long one, like a screen that scrolls, opens at the
// size of the others and scrolls. Pinching zooms it. The page stays visible behind a dark veil, and the picture grows
// out of its tile as it opens and shrinks back into it as it closes, so it never looks like a page of its own. Close,
// a click anywhere but the picture, and Esc close it; the side buttons and the arrow keys step through the page in
// reading order. Comment, or C, starts a comment: click its spot, then type it. Its pin stays on that spot.

/** A picture on a page, with the group it's in (null for a loose picture). */
export type PlacedPicture = { picture: Picture; group: Group | null }

/** The scale pinching last left a picture at. It holds for that picture only, so the next one opens at its own. */
type PinchedZoom = { picturePath: string; scale: number }

/** A point on the picture, as shares of its width and height, and where in the window it should stay. */
type PointOnPicture = { clientX: number; clientY: number; shareAcross: number; shareDown: number }

/** A comment being written on the picture: first its spot is chosen, then it's typed beside its pin. */
type NewPictureComment = {
  isPlacingPin: boolean
  draftSpot: CommentSpot | null
  isWriting: boolean
  start(): void
  placePin(spot: CommentSpot): void
  cancel(): void
  send(text: string): Promise<void>
}

const NO_ZOOM: ZoomLimits = { smallest: 1, largest: 1 }

/** Every picture on a page in reading order: along each row, then on to the next group, then the loose pictures. */
export function picturesInReadingOrder(page: Page): PlacedPicture[] {
  const groupedPictures = page.groups.flatMap((group) => group.pictures.map((picture) => ({ picture, group })))
  const loosePictures = page.loosePictures.map((picture) => ({ picture, group: null }))
  return [...groupedPictures, ...loosePictures]
}

export function LargeView(props: {
  project: ProjectData
  page: Page
  groupSlug: string | null
  pictureSlug: string
}) {
  const { project, page, groupSlug, pictureSlug } = props
  const readingOrder = picturesInReadingOrder(page)
  const index = readingOrder.findIndex(
    ({ picture, group }) => picture.slug === pictureSlug && (group?.slug ?? null) === groupSlug,
  )
  const shown = readingOrder[index] as PlacedPicture | undefined
  const previous = readingOrder[index - 1]
  const next = readingOrder[index + 1]
  const shownAddress = shown ? pictureAddress(project, page, shown.group, shown.picture) : null
  const viewRef = useRef<HTMLDivElement>(null)
  const pictureRef = useRef<HTMLDivElement>(null)
  const isClosing = useRef(false)
  const [copied, copy] = useCopyButton()
  const { openCommentId, pinsHidden, closeComment } = useCommentsOnScreen()
  const newComment = useNewPictureComment(project, page, shown)
  const commentsHere = shown ? commentsOnPicture(project.comments, page, shown.group, shown.picture) : []
  const pinnedComments = commentsWithPins(commentsHere, pinsHidden, openCommentId)
  const openCardComment = commentsHere.find((comment) => comment.id === openCommentId) ?? null
  const hasCommentsNotDone = commentsHere.some((comment) => comment.status !== 'done')

  const growPictureOutOfTile = () => {
    const view = viewRef.current
    const picture = pictureRef.current
    if (!view || !picture || shownAddress === null) return
    playOpening(view, picture, findPictureTile(shownAddress))
  }
  const close = () => {
    const view = viewRef.current
    if (!view || isClosing.current) return
    isClosing.current = true
    const tile = shownAddress === null ? null : findPictureTile(shownAddress)
    playClosing(view, pictureRef.current, tile).then(() => goBackToPage(project, page))
  }
  // A click outside the picture closes the large view, and one on the picture closes an open card. While a comment is
  // being written, only its own Cancel and Esc drop it.
  const answerClick = (event: React.MouseEvent) => {
    const target = event.target as Element
    const isOnCardOrButton = target.closest('.comment-card, button, .comment-pin') !== null
    const isOnPicture = target.closest('.large-picture') !== null
    if (isOnCardOrButton || newComment.draftSpot !== null) return
    if (newComment.isPlacingPin) {
      if (!isOnPicture) newComment.cancel()
      return
    }
    if (openCardComment) closeComment()
    else if (!isOnPicture) close()
  }
  const pressEscape = () => {
    if (newComment.isWriting) newComment.cancel()
    else if (openCardComment) closeComment()
    else close()
  }
  const stepTo = (target: PlacedPicture | undefined) => {
    if (!target || isClosing.current) return
    const address = pictureAddress(project, page, target.group, target.picture)
    navigate(address, { replace: true, state: historyState() })
  }

  useKeys({
    Escape: pressEscape,
    ArrowLeft: () => stepTo(previous),
    ArrowRight: () => stepTo(next),
    c: newComment.start,
    C: newComment.start,
  })
  usePreloadedPictures(project.slug, [previous?.picture, next?.picture])
  useSlideInOnStep(pictureRef, index)
  useFocusOnOpen(viewRef)
  const titleParts = [page.label, shown?.group?.label].filter((part) => part !== undefined)

  return (
    <div
      className="large-view"
      ref={viewRef}
      role="dialog"
      aria-modal="true"
      aria-label="Picture"
      tabIndex={-1}
      onClick={answerClick}
    >
      <div className="large-veil" />
      {shown ? (
        <ZoomablePicture
          project={project}
          picture={shown.picture}
          pictureRef={pictureRef}
          onFirstFit={growPictureOutOfTile}
          pins={<PicturePins comments={pinnedComments} draftSpot={newComment.draftSpot} />}
          onPlacePin={newComment.isPlacingPin ? newComment.placePin : null}
        />
      ) : (
        <p className="large-missing">This picture isn’t here any more.</p>
      )}
      <header className="large-header large-chrome">
        <p className="large-title">
          {titleParts.map((part, position) => (
            <span key={position}>{part} › </span>
          ))}
          <strong>{shown?.picture.label ?? pictureSlug}</strong>
          {shown && (
            <span className="large-count">
              {index + 1} of {readingOrder.length}
            </span>
          )}
        </p>
        <div className="large-actions">
          {shown && <CommentButtons newComment={newComment} hasCommentsNotDone={hasCommentsNotDone} />}
          {shown && (
            <button
              type="button"
              className="large-button"
              onClick={() => copy(project.copyPathPrefix + shown.picture.path)}
            >
              {copied ? 'Copied' : 'Copy path'}
            </button>
          )}
          <button type="button" className="large-button large-close" title="Close (Esc)" onClick={close}>
            <CrossIcon />
            Close
          </button>
        </div>
      </header>
      {previous && <StepButton direction="previous" onClick={() => stepTo(previous)} />}
      {next && <StepButton direction="next" onClick={() => stepTo(next)} />}
      {openCardComment && (
        <FloatingCard anchorSelector={largePinSelector(openCardComment.id)} className="large-chrome">
          <CommentCard comment={openCardComment} onClose={closeComment} />
        </FloatingCard>
      )}
      {shown && newComment.draftSpot && (
        <NewCommentCard
          anchorSelector={largePinSelector('draft')}
          title={[...titleParts, shown.picture.label].join(' › ')}
          className="large-chrome"
          onSend={newComment.send}
          onCancel={newComment.cancel}
        />
      )}
    </div>
  )
}

// The page behind shows the same pins on its tiles, so a card here looks only on the large picture for its pin.
function largePinSelector(commentId: string): string {
  return `.large-picture ${pinSelector(commentId)}`
}

// While a pin is being placed, the header says what to do and offers Cancel instead of Comment.
function CommentButtons(props: { newComment: NewPictureComment; hasCommentsNotDone: boolean }) {
  const { newComment, hasCommentsNotDone } = props
  const { pinsHidden, setPinsHidden } = useCommentsOnScreen()
  if (newComment.isPlacingPin) {
    return (
      <>
        <p className="large-hint">Click the spot the comment is about</p>
        <button type="button" className="large-button" title="Cancel (Esc)" onClick={newComment.cancel}>
          Cancel
        </button>
      </>
    )
  }
  return (
    <>
      {!newComment.isWriting && (
        <button type="button" className="large-button" title="Comment (C)" onClick={newComment.start}>
          <CommentIcon />
          Comment
        </button>
      )}
      {hasCommentsNotDone && (
        <button type="button" className="large-button" onClick={() => setPinsHidden(!pinsHidden)}>
          {pinsHidden ? 'Show pins' : 'Hide pins'}
        </button>
      )}
    </>
  )
}

function useNewPictureComment(project: ProjectData, page: Page, shown: PlacedPicture | undefined): NewPictureComment {
  const { openCommentId, closeComment, openCommentHere, reloadProject } = useCommentsOnScreen()
  const [isPlacingPin, setIsPlacingPin] = useState(false)
  const [draftSpot, setDraftSpot] = useState<CommentSpot | null>(null)
  const picturePath = shown?.picture.path ?? null

  // A comment being written belongs to the picture it was started on.
  useEffect(() => {
    setIsPlacingPin(false)
    setDraftSpot(null)
  }, [picturePath])

  const start = () => {
    if (!shown) return
    if (openCommentId !== null) closeComment()
    setDraftSpot(null)
    setIsPlacingPin(true)
  }
  const placePin = (spot: CommentSpot) => {
    setIsPlacingPin(false)
    setDraftSpot(spot)
  }
  const cancel = () => {
    setIsPlacingPin(false)
    setDraftSpot(null)
  }
  const send = async (text: string) => {
    if (!shown || !draftSpot) return
    const target = { page: page.slug, group: shown.group?.slug ?? null, picture: shown.picture.slug }
    const { id } = await startComment(project.slug, { target, spot: draftSpot, text })
    await reloadProject()
    setDraftSpot(null)
    openCommentHere(id)
  }
  const isWriting = isPlacingPin || draftSpot !== null
  return { isPlacingPin, draftSpot, isWriting, start, placePin, cancel, send }
}

// The picture on its stage, which fills the window and scrolls whenever the picture is bigger than its room. The
// picture only has its size once the room is measured, which is when it can grow out of its tile. Pinching zooms it
// around the point under your fingers; the next picture opens at its own scale again, from its top.
function ZoomablePicture(props: {
  project: ProjectData
  picture: Picture
  pictureRef: RefObject<HTMLDivElement | null>
  onFirstFit: () => void
  pins: ReactNode
  /** Set while a new comment's spot is being chosen: a click on the picture places its pin there. */
  onPlacePin: ((spot: CommentSpot) => void) | null
}) {
  const { project, picture, pictureRef, onFirstFit, pins, onPlacePin } = props
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const room = useRoomForPicture(stageRef, frameRef)
  const hasFitted = useRef(false)
  const [pinchedZoom, setPinchedZoom] = useState<PinchedZoom | null>(null)
  const projectPictureSizes = useMemo(() => sizesOfPicturesIn(project), [project])

  const ownSize = sizeOf(picture)
  const canBeSized = ownSize !== null && room !== null
  const opening = canBeSized ? openingScale(ownSize, room, projectPictureSizes) : 1
  const limits = canBeSized ? zoomLimits(ownSize, room, opening) : NO_ZOOM
  const pinchedScale = pinchedZoom?.picturePath === picture.path ? pinchedZoom.scale : null
  const scale = keepWithinLimits(pinchedScale ?? opening, limits)
  const shownWidth = canBeSized ? Math.round(ownSize.width * scale) : undefined
  const isWiderThanRoom = canBeSized && ownSize.width * scale > room.width + 1

  // Several pinch steps can arrive before the page catches up, so each one builds on the last scale asked for.
  const latestScale = useRef(scale)
  latestScale.current = scale
  const rememberPointUnderFingers = usePointKeptInPlace(stageRef, pictureRef, scale)
  usePinch((factor, clientX, clientY) => {
    const scaleAfterPinch = keepWithinLimits(latestScale.current * factor, limits)
    if (scaleAfterPinch === latestScale.current) return
    rememberPointUnderFingers(clientX, clientY)
    latestScale.current = scaleAfterPinch
    setPinchedZoom({ picturePath: picture.path, scale: scaleAfterPinch })
  })

  // Every picture you step to starts from its top at its opening scale, also one you pinched before.
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.scrollTo(0, 0)
    markWhetherScrolledDown(stage)
    setPinchedZoom(null)
  }, [picture.path])

  useLayoutEffect(() => {
    if (room === null || hasFitted.current) return
    hasFitted.current = true
    onFirstFit()
  }, [room, onFirstFit])

  // The spot is measured from the top left corner in shares of the picture's width, both across and down.
  const placePinWhereClicked = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!onPlacePin) return
    const box = event.currentTarget.getBoundingClientRect()
    onPlacePin({ across: (event.clientX - box.left) / box.width, down: (event.clientY - box.top) / box.width })
  }

  return (
    <div
      className="large-stage"
      ref={stageRef}
      tabIndex={-1}
      data-wider-than-room={isWiderThanRoom ? '' : undefined}
      onScroll={(event) => markWhetherScrolledDown(event.currentTarget)}
    >
      <div className="large-frame" ref={frameRef}>
        <div
          ref={pictureRef}
          className={canBeSized ? 'large-picture' : 'large-picture unknown-size'}
          data-placing-pin={onPlacePin ? '' : undefined}
          onClick={placePinWhereClicked}
        >
          <img
            src={pictureFileAddress(project.slug, picture)}
            width={shownWidth}
            height={canBeSized ? Math.round(ownSize.height * scale) : undefined}
            alt={picture.label}
            draggable={false}
          />
          {pins}
        </div>
      </div>
    </div>
  )
}

// Once the picture has scrolled up past its room, the stage cuts it off where the header begins (see the styles).
function markWhetherScrolledDown(stage: HTMLElement): void {
  stage.toggleAttribute('data-scrolled-down', stage.scrollTop > 0)
}

function sizeOf(picture: Picture): Size | null {
  const isSizeKnown = picture.width !== null && picture.height !== null
  return isSizeKnown ? { width: picture.width as number, height: picture.height as number } : null
}

function sizesOfPicturesIn(project: ProjectData): Size[] {
  const pictures = project.pages.flatMap(picturesInReadingOrder).map(({ picture }) => picture)
  return pictures.map(sizeOf).filter((size) => size !== null)
}

function StepButton({ direction, onClick }: { direction: 'previous' | 'next'; onClick: () => void }) {
  const label = direction === 'previous' ? 'Previous picture' : 'Next picture'
  const shortcut = direction === 'previous' ? '←' : '→'
  const chevron = direction === 'previous' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'
  return (
    <button
      type="button"
      className={`large-step ${direction} large-chrome`}
      aria-label={label}
      title={`${label} (${shortcut})`}
      onClick={onClick}
    >
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <path d={chevron} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

function CrossIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

// Back to the page: back in history if the picture was opened from it, so Forward opens it again; otherwise to the
// page's own address.
function goBackToPage(project: ProjectData, page: Page): void {
  if (historyState()?.openedFromPage) window.history.back()
  else navigate(addressOf(project.slug, page.slug), { replace: true })
}

// Stepping slides the next picture in from the side you're heading to.
function useSlideInOnStep(pictureRef: RefObject<HTMLElement | null>, index: number): void {
  const previousIndex = useRef(index)
  useLayoutEffect(() => {
    const direction = Math.sign(index - previousIndex.current)
    previousIndex.current = index
    const picture = pictureRef.current
    if (direction !== 0 && picture) playStep(picture, direction)
  }, [index, pictureRef])
}

// Focus moves into the large view, so its keys work straight away and a screen reader starts there. It lands on the
// stage, so the keys that scroll, like the down arrow and Space, move a picture that's longer than the window.
function useFocusOnOpen(viewRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const view = viewRef.current
    const stage = view?.querySelector<HTMLElement>('.large-stage')
    const focusTarget = stage ?? view
    focusTarget?.focus({ preventScroll: true })
  }, [viewRef])
}

// The room the picture has: the stage, less the frame's margins that keep it clear of the header and the step buttons.
function useRoomForPicture(
  stageRef: RefObject<HTMLElement | null>,
  frameRef: RefObject<HTMLElement | null>,
): Size | null {
  const [room, setRoom] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const stage = stageRef.current
    const frame = frameRef.current
    if (!stage || !frame) return
    const measure = () => setRoom(measureRoom(stage, frame))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stageRef, frameRef])
  return room
}

function measureRoom(stage: HTMLElement, frame: HTMLElement): Size {
  const margins = getComputedStyle(frame)
  const marginAcross = parseFloat(margins.paddingLeft) + parseFloat(margins.paddingRight)
  const marginDown = parseFloat(margins.paddingTop) + parseFloat(margins.paddingBottom)
  return {
    width: Math.max(1, stage.clientWidth - marginAcross),
    height: Math.max(1, stage.clientHeight - marginDown),
  }
}

// Keeps the point of the picture under your fingers where it is when the scale changes, by scrolling the stage. Call
// the returned function just before changing the scale.
function usePointKeptInPlace(
  stageRef: RefObject<HTMLElement | null>,
  pictureRef: RefObject<HTMLElement | null>,
  scale: number,
): (clientX: number, clientY: number) => void {
  const pendingPoint = useRef<PointOnPicture | null>(null)

  useLayoutEffect(() => {
    const stage = stageRef.current
    const picture = pictureRef.current
    const point = pendingPoint.current
    pendingPoint.current = null
    if (!stage || !picture || !point) return
    const box = picture.getBoundingClientRect()
    stage.scrollLeft += box.left + point.shareAcross * box.width - point.clientX
    stage.scrollTop += box.top + point.shareDown * box.height - point.clientY
  }, [stageRef, pictureRef, scale])

  return useCallback(
    (clientX: number, clientY: number) => {
      const picture = pictureRef.current
      const layoutHasNotCaughtUp = pendingPoint.current !== null
      if (!picture || layoutHasNotCaughtUp) return
      const box = picture.getBoundingClientRect()
      pendingPoint.current = {
        clientX,
        clientY,
        shareAcross: shareWithin(clientX - box.left, box.width),
        shareDown: shareWithin(clientY - box.top, box.height),
      }
    },
    [pictureRef],
  )
}

// How far along a length a point is, from 0 to 1; a point outside counts as the nearest end.
function shareWithin(distance: number, length: number): number {
  if (length <= 0) return 0
  return Math.min(1, Math.max(0, distance / length))
}

function useKeys(actions: Record<string, () => void>): void {
  const latestActions = useRef(actions)
  latestActions.current = actions
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const action = latestActions.current[event.key]
      const hasModifier = event.metaKey || event.ctrlKey || event.altKey
      if (!action || hasModifier || isTypingIn(event.target)) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

// Loading the neighbours ahead of time makes stepping instant.
function usePreloadedPictures(projectSlug: string, pictures: (Picture | undefined)[]): void {
  const presentPictures = pictures.filter((picture) => picture !== undefined)
  const addresses = presentPictures.map((picture) => pictureFileAddress(projectSlug, picture)).join('\n')
  useEffect(() => {
    addresses.split('\n').filter(Boolean).forEach((address) => {
      new Image().src = address
    })
  }, [addresses])
}
