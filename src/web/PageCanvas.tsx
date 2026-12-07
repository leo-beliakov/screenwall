import { useEffect, useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'
import { compareNames } from '../server/names.ts'
import { pictureFileAddress, startComment } from './api.ts'
import type { CommentTarget, Group, Page, Picture, ProjectData } from './api.ts'
import {
  CommentButton,
  commentAnchorSelector,
  CommentCard,
  CommentCount,
  FloatingCard,
  NewCommentCard,
  PicturePins,
  pinSelector,
  PinsBesideName,
} from './Comments.tsx'
import { useCommentsOnScreen } from './commentsOnScreen.ts'
import {
  commentsAnywhereOnPage,
  commentsOnGroup,
  commentsOnPageItself,
  commentsOnPicture,
  commentsWithPins,
  countOpenComments,
} from './commentsOnWall.ts'
import { Link } from './Link.tsx'
import { Note } from './Note.tsx'
import { addressOf, isPlainLeftClick, navigate } from './router.ts'
import { fullLabelOf, parentOf, subPagesOf } from './subPages.ts'
import { formatTimeAgo } from './time.ts'
import { useNow } from './useNow.ts'

// The canvas: the page's name, time and note, then one row of pictures per group, a row for each sub-page among
// them, the loose pictures and the skipped line. It scrolls down; each row scrolls sideways on its own, so scrolling
// one leaves the others where they are.

const SCROLL_MEMORY_KEY = 'screenwall-scroll:'

/** How far a page is scrolled down, and how far each of its rows is scrolled sideways, by the row's name. */
type ScrollPosition = { top: number; rows: Record<string, number> }

/** Where a new comment on a group or page goes, and the Comment button its card opens beside. */
type NewCommentPlace = { target: CommentTarget; anchorId: string; title: string }

/** A row on the canvas: one of the page's groups, or one of its sub-pages. */
type RowOnPage = { kind: 'group'; group: Group } | { kind: 'sub-page'; subPage: Page }

/** One page of a project, on a canvas that scrolls down, with rows of pictures that scroll sideways. */
export function PageCanvas(props: {
  project: ProjectData
  page: Page
  scale: number
  canvasRef: RefObject<HTMLElement | null>
  isPictureOpenLarge: boolean
}) {
  const { project, page, scale, canvasRef, isPictureOpenLarge } = props
  const now = useNow()
  const commentsOnScreen = useCommentsOnScreen()
  const { openCommentId, commentsHidden, closeComment, openCommentHere, reloadProject } = commentsOnScreen
  const [newCommentPlace, setNewCommentPlace] = useState<NewCommentPlace | null>(null)
  useRememberedScrollPosition(canvasRef, `${project.slug}/${page.slug}`)
  const parent = parentOf(project.pages, page)
  const pageLabel = fullLabelOf(project.pages, page)
  const rows = rowsOnPage(page, subPagesOf(project.pages, page))
  const isEmptyPage = rows.length === 0 && page.loosePictures.length === 0
  const hasSkippedPictures = page.skippedPictureCount > 0 || page.skippedCountStoppedEarly
  const pagePins = commentsWithPins(commentsOnPageItself(project.comments, page), commentsOnScreen)
  const pinsOfGroup = (group: Group) =>
    commentsWithPins(commentsOnGroup(project.comments, page, group), commentsOnScreen)
  const openCardComment = findCommentToOpenOnPage(project, page, openCommentId, isPictureOpenLarge)
  useOpenPinScrolledIntoSight(openCardComment?.id ?? null, commentsOnScreen.takeCenteringOn)
  // With comments off there are no Comment buttons, except the one whose new comment is being written.
  const showsCommentButton = (anchorId: string) => !commentsHidden || newCommentPlace?.anchorId === anchorId

  const sendNewComment = async (text: string) => {
    if (!newCommentPlace) return
    const { id } = await startComment(project.slug, { target: newCommentPlace.target, spot: null, text })
    await reloadProject()
    setNewCommentPlace(null)
    openCommentHere(id)
  }

  return (
    <main className="canvas" ref={canvasRef} data-card-open={openCardComment ? '' : undefined}>
      <div className="canvas-content">
        <header className="page-header">
          {parent && (
            <nav className="breadcrumb" aria-label="Page of this sub-page">
              <Link to={addressOf(project.slug, parent.slug)}>{parent.label}</Link>
              <span aria-hidden="true">›</span>
            </nav>
          )}
          <div className="title-line">
            <h1 className="page-title">{page.label}</h1>
            <PinsBesideName comments={pagePins} />
            {showsCommentButton('page') && (
              <CommentButton
                anchorId="page"
                onClick={() => setNewCommentPlace(newCommentPlaceForPage(page, pageLabel))}
              />
            )}
          </div>
          {page.newestPictureTime !== null && (
            <p className="made">Made {formatTimeAgo(page.newestPictureTime, now)}</p>
          )}
          {page.note && <Note text={page.note} />}
        </header>
        {isEmptyPage && <p className="quiet-line">No pictures on this page yet</p>}
        {rows.map((row) => {
          if (row.kind === 'sub-page') {
            return <SubPageRow key={row.subPage.slug} project={project} subPage={row.subPage} scale={scale} />
          }
          const { group } = row
          return (
            <section key={group.folderName} className="group">
              <div className="group-header">
                <div className="title-line">
                  <h2 className="group-title">{group.label}</h2>
                  <PinsBesideName comments={pinsOfGroup(group)} />
                  {showsCommentButton(`group/${group.slug}`) && (
                    <CommentButton
                      anchorId={`group/${group.slug}`}
                      onClick={() => setNewCommentPlace(newCommentPlaceForGroup(page, pageLabel, group))}
                    />
                  )}
                </div>
                {group.note && <Note text={group.note} />}
              </div>
              {group.pictures.length === 0 ? (
                <p className="quiet-line">No pictures yet</p>
              ) : (
                <PictureRow project={project} page={page} group={group} pictures={group.pictures} scale={scale} />
              )}
            </section>
          )
        })}
        {page.loosePictures.length > 0 && (
          <section className="group loose" aria-label="Pictures outside any group">
            <PictureRow project={project} page={page} group={null} pictures={page.loosePictures} scale={scale} />
          </section>
        )}
        {hasSkippedPictures && <p className="skipped">{describeSkippedPictures(page)}</p>}
      </div>
      {openCardComment && (
        <FloatingCard anchorSelector={pinSelector(openCardComment.id)} onDismiss={closeComment}>
          <CommentCard comment={openCardComment} onClose={closeComment} />
        </FloatingCard>
      )}
      {newCommentPlace && (
        <NewCommentCard
          anchorSelector={commentAnchorSelector(newCommentPlace.anchorId)}
          title={newCommentPlace.title}
          onSend={sendNewComment}
          onCancel={() => setNewCommentPlace(null)}
        />
      )}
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
  const commentsOnScreen = useCommentsOnScreen()
  const commentsHere = commentsOnPicture(project.comments, page, group, picture)
  const pinnedComments = commentsWithPins(commentsHere, commentsOnScreen)
  const address = pictureAddress(project, page, group, picture)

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
      <span className="picture-frame">
        <ScaledPicture project={project} picture={picture} scale={scale} alt={picture.label} />
        <PicturePins comments={pinnedComments} isInsideLink />
      </span>
    </a>
  )
}

// A sub-page's row on its page: its name, which opens it, its size and comment count, then the first picture of each
// of its rows, which opens it too.
function SubPageRow({ project, subPage, scale }: { project: ProjectData; subPage: Page; scale: number }) {
  const address = addressOf(project.slug, subPage.slug)
  const groupsWithPictures = subPage.groups.filter((group) => group.pictures.length > 0)
  const openComments = countOpenComments(commentsAnywhereOnPage(project.comments, subPage))
  return (
    <section className="group">
      <div className="group-header">
        <div className="title-line">
          <h2 className="group-title">
            <Link to={address} className="sub-page-link">
              {subPage.label} ›
            </Link>
          </h2>
          <span className="sub-page-size">{describeSizeOf(subPage)}</span>
          <CommentCount openComments={openComments} />
        </div>
      </div>
      {groupsWithPictures.length === 0 ? (
        <p className="quiet-line">No pictures yet</p>
      ) : (
        <div className="row" data-row={`sub-page/${subPage.slug}`}>
          {groupsWithPictures.map((group) => (
            <FirstPictureTile key={group.folderName} project={project} group={group} scale={scale} to={address} />
          ))}
        </div>
      )}
    </section>
  )
}

// The first picture of one of a sub-page's rows, labelled with the row's name and how many pictures it has.
function FirstPictureTile(props: { project: ProjectData; group: Group; scale: number; to: string }) {
  const { project, group, scale, to } = props
  const pictureCount = group.pictures.length
  return (
    <a
      className="picture first-picture"
      href={to}
      onClick={(event) => {
        if (!isPlainLeftClick(event)) return
        event.preventDefault()
        navigate(to)
      }}
    >
      <span className="picture-label" title={`${group.label}: ${countOf(pictureCount, 'picture')}`}>
        {group.label} · {pictureCount}
      </span>
      <span className="picture-frame">
        <ScaledPicture project={project} picture={group.pictures[0]} scale={scale} alt={group.label} />
      </span>
    </a>
  )
}

// A picture at the canvas's scale. One whose size isn't known is zoomed instead, once it loads.
function ScaledPicture(props: { project: ProjectData; picture: Picture; scale: number; alt: string }) {
  const { project, picture, scale, alt } = props
  const isSizeKnown = picture.width !== null && picture.height !== null
  const width = isSizeKnown ? Math.max(1, Math.round((picture.width as number) * scale)) : undefined
  const height = isSizeKnown ? Math.max(1, Math.round((picture.height as number) * scale)) : undefined
  return (
    <img
      src={pictureFileAddress(project.slug, picture)}
      width={width}
      height={height}
      style={isSizeKnown ? undefined : { zoom: scale }}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  )
}

// A page's sub-pages sit among its own groups, in folder order.
function rowsOnPage(page: Page, subPages: Page[]): RowOnPage[] {
  const groupRows = page.groups.map((group): RowOnPage => ({ kind: 'group', group }))
  const subPageRows = subPages.map((subPage): RowOnPage => ({ kind: 'sub-page', subPage }))
  return [...groupRows, ...subPageRows].sort((a, b) => compareNames(folderNameOf(a), folderNameOf(b)))
}

function folderNameOf(row: RowOnPage): string {
  return row.kind === 'group' ? row.group.folderName : (row.subPage.folderName ?? '')
}

function describeSizeOf(subPage: Page): string {
  const pictureCount = subPage.groups.reduce((count, group) => count + group.pictures.length, 0)
  return `${countOf(subPage.groups.length, 'row')} · ${countOf(pictureCount, 'picture')}`
}

function countOf(count: number, thing: string): string {
  return count === 1 ? `1 ${thing}` : `${count} ${thing}s`
}

// Any comment on this page opens its card here, beside its pin, except a picture's while the picture is open large,
// which shows the card itself.
function findCommentToOpenOnPage(
  project: ProjectData,
  page: Page,
  openCommentId: string | null,
  isPictureOpenLarge: boolean,
) {
  const openComment = project.comments.find((comment) => comment.id === openCommentId)
  const isOnThisPage = openComment?.isFound === true && openComment.target.page === page.slug
  const isOnPictureOpenLarge = openComment?.target.picture !== null && isPictureOpenLarge
  return isOnThisPage && !isOnPictureOpenLarge ? openComment : null
}

function newCommentPlaceForPage(page: Page, pageLabel: string): NewCommentPlace {
  return { target: { page: page.slug, group: null, picture: null }, anchorId: 'page', title: pageLabel }
}

function newCommentPlaceForGroup(page: Page, pageLabel: string, group: Group): NewCommentPlace {
  const target = { page: page.slug, group: group.slug, picture: null }
  return { target, anchorId: `group/${group.slug}`, title: `${pageLabel} › ${group.label}` }
}

// A comment opened by its address may be on a group further down the page. One picked in the panel comes to the
// middle of the screen, sideways too, and its pin pulses as it arrives.
function useOpenPinScrolledIntoSight(openCommentId: string | null, takeCenteringOn: (commentId: string) => boolean) {
  useEffect(() => {
    if (openCommentId === null) return
    const pin = document.querySelector<HTMLElement>(pinSelector(openCommentId))
    if (!pin) return
    if (!takeCenteringOn(openCommentId)) {
      pin.scrollIntoView({ block: 'nearest' })
      return
    }
    pin.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
    pin.classList.remove('just-centered')
    // Reading the size restarts the pulse on a pin that's still pulsing.
    void pin.offsetWidth
    pin.classList.add('just-centered')
    pin.addEventListener('animationend', () => pin.classList.remove('just-centered'), { once: true })
  }, [openCommentId, takeCenteringOn])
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
