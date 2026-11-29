import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { pictureFileAddress } from './api.ts'
import type { Group, Page, Picture, ProjectData } from './api.ts'
import { useCopyButton } from './copyText.ts'
import { playClosing, playOpening, playStep } from './largeViewMotion.ts'
import { findPictureTile, pictureAddress } from './PageCanvas.tsx'
import { addressOf, historyState, navigate } from './router.ts'

// A picture open large over the page, as big as fits the window. The page stays visible behind a dark veil, and the
// picture grows out of its tile as it opens and shrinks back into it as it closes, so it never looks like a page of its
// own. Close, a click anywhere but the picture, and Esc close it; the side buttons and the arrow keys step through the
// page in reading order.

/** A picture on a page, with the group it's in (null for a loose picture). */
export type PlacedPicture = { picture: Picture; group: Group | null }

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
  const pictureRef = useRef<HTMLImageElement>(null)
  const isClosing = useRef(false)
  const [copied, copy] = useCopyButton()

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
  const closeUnlessOnPictureOrButton = (event: React.MouseEvent) => {
    const isOnPictureOrButton = (event.target as Element).closest('.large-picture, button') !== null
    if (!isOnPictureOrButton) close()
  }
  const stepTo = (target: PlacedPicture | undefined) => {
    if (!target || isClosing.current) return
    const address = pictureAddress(project, page, target.group, target.picture)
    navigate(address, { replace: true, state: historyState() })
  }

  useKeys({ Escape: close, ArrowLeft: () => stepTo(previous), ArrowRight: () => stepTo(next) })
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
      onClick={closeUnlessOnPictureOrButton}
    >
      <div className="large-veil" />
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
      {shown ? (
        <FittedPicture
          project={project}
          picture={shown.picture}
          pictureRef={pictureRef}
          onFirstFit={growPictureOutOfTile}
        />
      ) : (
        <p className="large-missing">This picture isn’t here any more.</p>
      )}
      {previous && <StepButton direction="previous" onClick={() => stepTo(previous)} />}
      {next && <StepButton direction="next" onClick={() => stepTo(next)} />}
    </div>
  )
}

// As big as fits the stage. It only has its size once the stage is measured, which is when it can grow out of its tile.
function FittedPicture(props: {
  project: ProjectData
  picture: Picture
  pictureRef: RefObject<HTMLImageElement | null>
  onFirstFit: () => void
}) {
  const { project, picture, pictureRef, onFirstFit } = props
  const stageRef = useRef<HTMLDivElement>(null)
  const stage = useElementSize(stageRef)
  const hasFitted = useRef(false)
  const isSizeKnown = picture.width !== null && picture.height !== null && stage !== null
  const fit = isSizeKnown
    ? Math.min(stage.width / (picture.width as number), stage.height / (picture.height as number))
    : 1

  useLayoutEffect(() => {
    if (stage === null || hasFitted.current) return
    hasFitted.current = true
    onFirstFit()
  }, [stage, onFirstFit])

  return (
    <div className="large-stage" ref={stageRef}>
      <img
        ref={pictureRef}
        className={isSizeKnown ? 'large-picture' : 'large-picture unknown-size'}
        src={pictureFileAddress(project.slug, picture)}
        width={isSizeKnown ? Math.round((picture.width as number) * fit) : undefined}
        height={isSizeKnown ? Math.round((picture.height as number) * fit) : undefined}
        alt={picture.label}
      />
    </div>
  )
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
function useSlideInOnStep(pictureRef: RefObject<HTMLImageElement | null>, index: number): void {
  const previousIndex = useRef(index)
  useLayoutEffect(() => {
    const direction = Math.sign(index - previousIndex.current)
    previousIndex.current = index
    const picture = pictureRef.current
    if (direction !== 0 && picture) playStep(picture, direction)
  }, [index, pictureRef])
}

// Focus moves into the large view, so its keys work straight away and a screen reader starts there.
function useFocusOnOpen(viewRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    viewRef.current?.focus({ preventScroll: true })
  }, [viewRef])
}

function useElementSize(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

function useKeys(actions: Record<string, () => void>): void {
  const latestActions = useRef(actions)
  latestActions.current = actions
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const action = latestActions.current[event.key]
      const hasModifier = event.metaKey || event.ctrlKey || event.altKey
      if (!action || hasModifier) return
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
