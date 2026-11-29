import { useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { pictureFileAddress } from './api.ts'
import type { Group, Page, Picture, ProjectData } from './api.ts'
import { Note } from './Note.tsx'
import { addressOf, isPlainLeftClick, navigate } from './router.ts'
import { formatTimeAgo, useNow } from './time.ts'

// The canvas: the page's name, time and note, then one row of pictures per group, the loose pictures and the
// skipped line. It scrolls down and to the right; the text stays at the left edge.

const SCROLL_MEMORY_KEY = 'screenwall-scroll:'

/** One page of a project, laid out on a canvas that scrolls both ways. */
export function PageCanvas(props: {
  project: ProjectData
  page: Page
  scale: number
  canvasRef: RefObject<HTMLElement | null>
}) {
  const { project, page, scale, canvasRef } = props
  const now = useNow()
  useCanvasWidthForText(canvasRef)
  useRememberedScrollPosition(canvasRef, `${project.slug}/${page.slug}`)
  const isEmptyPage = page.groups.length === 0 && page.loosePictures.length === 0
  const hasSkippedPictures = page.skippedPictureCount > 0 || page.skippedCountStoppedEarly

  return (
    <main className="canvas" ref={canvasRef}>
      <div className="canvas-content">
        <header className="page-header pinned">
          <h1 className="page-title">{page.label}</h1>
          {page.newestPictureTime !== null && (
            <p className="made">Made {formatTimeAgo(page.newestPictureTime, now)}</p>
          )}
          {page.note && <Note text={page.note} />}
        </header>
        {isEmptyPage && <p className="pinned quiet-line">No pictures on this page yet</p>}
        {page.groups.map((group) => (
          <section key={group.folderName} className="group">
            <div className="group-header pinned">
              <h2 className="group-title">{group.label}</h2>
              {group.note && <Note text={group.note} />}
            </div>
            {group.pictures.length === 0 ? (
              <p className="pinned quiet-line">No pictures yet</p>
            ) : (
              <PictureRow project={project} page={page} group={group} pictures={group.pictures} scale={scale} />
            )}
          </section>
        ))}
        {page.loosePictures.length > 0 && (
          <section className="group loose" aria-label="Pictures outside any group">
            <PictureRow project={project} page={page} group={null} pictures={page.loosePictures} scale={scale} />
          </section>
        )}
        {hasSkippedPictures && <p className="pinned skipped">{describeSkippedPictures(page)}</p>}
      </div>
    </main>
  )
}

/** Where a picture opens large: /project/page/group/picture, or /project/page/picture for a loose one. */
export function pictureAddress(project: ProjectData, page: Page, group: Group | null, picture: Picture): string {
  return group === null
    ? addressOf(project.slug, page.slug, picture.slug)
    : addressOf(project.slug, page.slug, group.slug, picture.slug)
}

function PictureRow(props: { project: ProjectData; page: Page; group: Group | null; pictures: Picture[]; scale: number }) {
  return (
    <div className="row">
      {props.pictures.map((picture) => (
        <PictureTile key={picture.path} {...props} picture={picture} />
      ))}
    </div>
  )
}

function PictureTile(props: { project: ProjectData; page: Page; group: Group | null; picture: Picture; scale: number }) {
  const { project, page, group, picture, scale } = props
  const address = pictureAddress(project, page, group, picture)
  const isSizeKnown = picture.width !== null && picture.height !== null
  const width = isSizeKnown ? Math.max(1, Math.round((picture.width as number) * scale)) : undefined
  const height = isSizeKnown ? Math.max(1, Math.round((picture.height as number) * scale)) : undefined

  return (
    <a
      className="picture"
      href={address}
      onClick={(event) => {
        if (!isPlainLeftClick(event)) return
        event.preventDefault()
        navigate(address, { state: { openedFromPage: true } })
      }}
    >
      <span className="picture-label" title={picture.label}>
        {picture.label}
      </span>
      <img
        src={pictureFileAddress(project.slug, picture)}
        width={width}
        height={height}
        style={isSizeKnown ? undefined : { zoom: scale }}
        alt={picture.label}
        loading="lazy"
        decoding="async"
        draggable={false}
      />
    </a>
  )
}

function describeSkippedPictures(page: Page): string {
  const count = page.skippedPictureCount
  if (page.skippedCountStoppedEarly) {
    return `More than ${count} pictures skipped: they’re in folders inside groups, which Screenwall doesn’t show.`
  }
  if (count === 1) return '1 picture skipped: it’s in a folder inside a group, which Screenwall doesn’t show.'
  return `${count} pictures skipped: they’re in folders inside groups, which Screenwall doesn’t show.`
}

// Pinned text is never wider than the visible part of the canvas, so it stays readable however far you scroll.
function useCanvasWidthForText(canvasRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new ResizeObserver(() => canvas.style.setProperty('--canvas-width', `${canvas.clientWidth}px`))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [canvasRef])
}

// Each page remembers where it was scrolled to for this tab, so a reload or coming back to the page keeps your place.
function useRememberedScrollPosition(canvasRef: RefObject<HTMLElement | null>, pageKey: string): void {
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const remembered = readRememberedScroll(pageKey)
    canvas.scrollTo(remembered.left, remembered.top)

    let frame = 0
    const rememberScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => writeRememberedScroll(pageKey, canvas.scrollLeft, canvas.scrollTop))
    }
    canvas.addEventListener('scroll', rememberScroll, { passive: true })
    return () => {
      canvas.removeEventListener('scroll', rememberScroll)
      cancelAnimationFrame(frame)
    }
  }, [canvasRef, pageKey])
}

function readRememberedScroll(pageKey: string): { left: number; top: number } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SCROLL_MEMORY_KEY + pageKey) ?? 'null')
    return { left: Number(saved?.left) || 0, top: Number(saved?.top) || 0 }
  } catch {
    return { left: 0, top: 0 }
  }
}

function writeRememberedScroll(pageKey: string, left: number, top: number): void {
  try {
    sessionStorage.setItem(SCROLL_MEMORY_KEY + pageKey, JSON.stringify({ left, top }))
  } catch {
    // Storage can be unavailable; the page works without it.
  }
}
