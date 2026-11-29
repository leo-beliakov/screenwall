import { useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { pictureFileAddress } from './api.ts'
import type { Group, Page, Picture, ProjectData } from './api.ts'
import { Note } from './Note.tsx'
import { addressOf, isPlainLeftClick, navigate } from './router.ts'
import { formatTimeAgo, useNow } from './time.ts'

// The canvas: the page's name, time and note, then one row of pictures per group, the loose pictures and the
// skipped line. It scrolls down; each row scrolls sideways on its own, so scrolling one leaves the others where they are.

const SCROLL_MEMORY_KEY = 'screenwall-scroll:'

/** How far a page is scrolled down, and how far each of its rows is scrolled sideways, by the row's name. */
type ScrollPosition = { top: number; rows: Record<string, number> }

/** One page of a project, on a canvas that scrolls down, with rows of pictures that scroll sideways. */
export function PageCanvas(props: {
  project: ProjectData
  page: Page
  scale: number
  canvasRef: RefObject<HTMLElement | null>
}) {
  const { project, page, scale, canvasRef } = props
  const now = useNow()
  useRememberedScrollPosition(canvasRef, `${project.slug}/${page.slug}`)
  const isEmptyPage = page.groups.length === 0 && page.loosePictures.length === 0
  const hasSkippedPictures = page.skippedPictureCount > 0 || page.skippedCountStoppedEarly

  return (
    <main className="canvas" ref={canvasRef}>
      <div className="canvas-content">
        <header className="page-header">
          <h1 className="page-title">{page.label}</h1>
          {page.newestPictureTime !== null && (
            <p className="made">Made {formatTimeAgo(page.newestPictureTime, now)}</p>
          )}
          {page.note && <Note text={page.note} />}
        </header>
        {isEmptyPage && <p className="quiet-line">No pictures on this page yet</p>}
        {page.groups.map((group) => (
          <section key={group.folderName} className="group">
            <div className="group-header">
              <h2 className="group-title">{group.label}</h2>
              {group.note && <Note text={group.note} />}
            </div>
            {group.pictures.length === 0 ? (
              <p className="quiet-line">No pictures yet</p>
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
        {hasSkippedPictures && <p className="skipped">{describeSkippedPictures(page)}</p>}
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

/** The picture's tile on the open page, found by the address it links to; null if the page doesn't show it. */
export function findPictureTile(address: string): HTMLElement | null {
  return document.querySelector(`a.picture[href="${CSS.escape(address)}"]`)
}

function PictureRow(props: { project: ProjectData; page: Page; group: Group | null; pictures: Picture[]; scale: number }) {
  // What the row's scroll position is remembered by. "group/" keeps a group called "loose" apart from the loose pictures.
  const rowName = props.group === null ? 'loose' : `group/${props.group.slug}`
  return (
    <div className="row" data-row={rowName}>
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

// Each page remembers, for this tab, how far it was scrolled down and how far each row was scrolled sideways, so a
// reload or coming back to the page keeps your place.
function useRememberedScrollPosition(canvasRef: RefObject<HTMLElement | null>, pageKey: string): void {
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    restoreScrollPosition(canvas, readRememberedScroll(pageKey))

    let frame = 0
    const rememberScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => writeRememberedScroll(pageKey, measureScrollPosition(canvas)))
    }
    // Scrolling a row doesn't bubble up to the canvas, so the canvas catches it on the way down instead.
    canvas.addEventListener('scroll', rememberScroll, { capture: true, passive: true })
    return () => {
      canvas.removeEventListener('scroll', rememberScroll, { capture: true })
      cancelAnimationFrame(frame)
    }
  }, [canvasRef, pageKey])
}

function measureScrollPosition(canvas: HTMLElement): ScrollPosition {
  const scrolledRows = findRows(canvas).filter((row) => row.scrollLeft > 0)
  const rows = Object.fromEntries(scrolledRows.map((row) => [nameOfRow(row), row.scrollLeft]))
  return { top: canvas.scrollTop, rows }
}

// Every row is set, including the ones not remembered: a row can be kept from the page shown before.
function restoreScrollPosition(canvas: HTMLElement, position: ScrollPosition): void {
  canvas.scrollTop = position.top
  for (const row of findRows(canvas)) row.scrollLeft = position.rows[nameOfRow(row)] ?? 0
}

function findRows(canvas: HTMLElement): HTMLElement[] {
  return Array.from(canvas.querySelectorAll<HTMLElement>('.row[data-row]'))
}

function nameOfRow(row: HTMLElement): string {
  return row.dataset.row ?? ''
}

function readRememberedScroll(pageKey: string): ScrollPosition {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SCROLL_MEMORY_KEY + pageKey) ?? 'null')
    const rows = Object.entries(saved?.rows ?? {}).map(([name, left]) => [name, Number(left) || 0])
    return { top: Number(saved?.top) || 0, rows: Object.fromEntries(rows) }
  } catch {
    return { top: 0, rows: {} }
  }
}

function writeRememberedScroll(pageKey: string, position: ScrollPosition): void {
  try {
    sessionStorage.setItem(SCROLL_MEMORY_KEY + pageKey, JSON.stringify(position))
  } catch {
    // Storage can be unavailable; the page works without it.
  }
}
