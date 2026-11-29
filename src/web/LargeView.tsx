import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pictureFileAddress } from './api.ts'
import type { Group, Page, Picture, ProjectData } from './api.ts'
import { useCopyButton } from './copyText.ts'
import { pictureAddress } from './PageCanvas.tsx'
import { addressOf, historyState, navigate } from './router.ts'

// A picture open large over the page, as big as fits the window. Left and right arrows step through the page in
// reading order; Esc or a click outside the picture closes it.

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
  const [copied, copy] = useCopyButton()

  const close = () => {
    if (historyState()?.openedFromPage) window.history.back()
    else navigate(addressOf(project.slug, page.slug), { replace: true })
  }
  const stepTo = (target: PlacedPicture | undefined) => {
    if (!target) return
    const address = pictureAddress(project, page, target.group, target.picture)
    navigate(address, { replace: true, state: historyState() })
  }

  useKeys({ Escape: close, ArrowLeft: () => stepTo(previous), ArrowRight: () => stepTo(next) })
  usePreloadedPictures(project.slug, [previous?.picture, next?.picture])
  const titleParts = [page.label, shown?.group?.label].filter((part) => part !== undefined)

  return (
    <div className="large-view" role="dialog" aria-modal="true" aria-label="Picture" onClick={close}>
      <header className="large-header">
        <p className="large-title">
          {titleParts.map((part, position) => (
            <span key={position}>{part} › </span>
          ))}
          <strong>{shown?.picture.label ?? pictureSlug}</strong>
        </p>
        {shown && (
          <button
            type="button"
            className="button"
            onClick={(event) => {
              event.stopPropagation()
              copy(project.copyPathPrefix + shown.picture.path)
            }}
          >
            {copied ? 'Copied' : 'Copy path'}
          </button>
        )}
      </header>
      {shown ? (
        <FittedPicture project={project} picture={shown.picture} />
      ) : (
        <p className="large-missing">This picture isn’t here any more.</p>
      )}
    </div>
  )
}

function FittedPicture({ project, picture }: { project: ProjectData; picture: Picture }) {
  const stageRef = useRef<HTMLDivElement>(null)
  const stage = useElementSize(stageRef)
  const isSizeKnown = picture.width !== null && picture.height !== null && stage !== null
  const fit = isSizeKnown
    ? Math.min(stage.width / (picture.width as number), stage.height / (picture.height as number))
    : 1

  return (
    <div className="large-stage" ref={stageRef}>
      <img
        className={isSizeKnown ? 'large-picture' : 'large-picture unknown-size'}
        src={pictureFileAddress(project.slug, picture)}
        width={isSizeKnown ? Math.round((picture.width as number) * fit) : undefined}
        height={isSizeKnown ? Math.round((picture.height as number) * fit) : undefined}
        alt={picture.label}
        onClick={(event) => event.stopPropagation()}
      />
    </div>
  )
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

// Loading the neighbours ahead of time makes stepping with the arrow keys instant.
function usePreloadedPictures(projectSlug: string, pictures: (Picture | undefined)[]): void {
  const presentPictures = pictures.filter((picture) => picture !== undefined)
  const addresses = presentPictures.map((picture) => pictureFileAddress(projectSlug, picture)).join('\n')
  useEffect(() => {
    addresses.split('\n').filter(Boolean).forEach((address) => {
      new Image().src = address
    })
  }, [addresses])
}
