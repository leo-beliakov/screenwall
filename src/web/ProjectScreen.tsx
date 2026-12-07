import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ApiError, loadProject, projectChangesAddress, recordProjectOpened, saveFoldedPage } from './api.ts'
import type { Page, ProjectData, ShownComment } from './api.ts'
import { CommentCount, ResolvedNote } from './Comments.tsx'
import { CommentsContext, useCommentsOnScreenState } from './commentsOnScreen.ts'
import {
  addressOfComment,
  commentsAnywhereOnPage,
  commentsOnPageAndItsSubPages,
  countOpenComments,
} from './commentsOnWall.ts'
import { CommentsCorner, CommentsPanel } from './CommentsPanel.tsx'
import { EmptyProject } from './EmptyProject.tsx'
import { LargeView } from './LargeView.tsx'
import { Link } from './Link.tsx'
import { PageCanvas } from './PageCanvas.tsx'
import { MAX_SIZE, MIN_SIZE, usePictureSize, usePinch, useZoomAnchor } from './pictureSize.ts'
import { ProjectMenu } from './ProjectMenu.tsx'
import { addressOf, navigate } from './router.ts'
import type { ProjectRoute } from './router.ts'
import { findPlaceOfAddress, fullLabelOf, subPagesOf, topLevelPagesOf } from './subPages.ts'

// A project: the list of pages on the left, the open page on the canvas with its comments in a panel beside it, and
// the picture open large, if any.

type LoadedProject = { project: ProjectData | null; problem: string | null }

/** The project as loaded, kept up to date with the server, and a way to load it again at once after a change. */
type LiveProject = LoadedProject & { reloadProject: () => Promise<void> }

/** Which pages have their sub-pages folded away in the sidebar, and a way to fold or unfold one. */
type PageFolds = { foldedPages: string[]; setPageFolded(pageSlug: string, folded: boolean): void }

/** The folds last made on this screen, and in which project. */
type FoldsChoice = { projectSlug: string; foldedPages: string[] }

const CANT_REACH_SCREENWALL = 'Can’t reach Screenwall. Is it still running?'

export function ProjectScreen({ route }: { route: ProjectRoute }) {
  const { project, problem, reloadProject } = useLiveProject(route.project)
  if (project === null) return problem ? <p className="screen-problem">{problem}</p> : null
  return <ProjectView project={project} route={route} problem={problem} reloadProject={reloadProject} />
}

function ProjectView(props: {
  project: ProjectData
  route: ProjectRoute
  problem: string | null
  reloadProject: () => Promise<void>
}) {
  const { project, route, problem, reloadProject } = props
  const canvasRef = useRef<HTMLElement>(null)
  const [size, changeSize] = usePictureSize(project.slug, project.pictureSize)
  const scale = size / 100
  const rememberZoomAnchor = useZoomAnchor(canvasRef, scale)
  const isOldCommentsAddress = route.page === project.commentsPageSlug
  const { page, groupSlug, pictureSlug } = findPlaceOfAddress(project.pages, route.page, route.partsAfterPage)
  const isPictureOpenLarge = page !== null && pictureSlug !== null
  const commentsOnScreen = useCommentsOnScreenState(project, route.comment, reloadProject)
  usePinch((factor, clientX, clientY) => {
    // A picture open large takes the pinch itself; the page behind it keeps its size.
    if (isPictureOpenLarge) return
    rememberZoomAnchor(clientX, clientY)
    changeSize((previous) => previous * factor)
  })
  const hasPictures = project.pages.some(pageHasPictures)
  const screenName = page && fullLabelOf(project.pages, page)
  useDocumentTitle(screenName ? `${screenName} – ${project.name}` : project.name)
  useOldCommentsAddressRedirected(project, route, isOldCommentsAddress)

  if (!project.folderExists) {
    return (
      <ProjectWithoutPages project={project}>
        <p>This project’s folder isn’t there any more: {project.folder}</p>
        <Link to="/">Back to the start screen</Link>
      </ProjectWithoutPages>
    )
  }
  if (!hasPictures) {
    return (
      <ProjectWithoutPages project={project}>
        <EmptyProject project={project} />
      </ProjectWithoutPages>
    )
  }
  if (isOldCommentsAddress) return null
  const changeSizeWithSlider = (value: number) => {
    rememberZoomAnchor()
    changeSize(() => value)
  }

  const showsPageList = project.pages.length > 1

  return (
    <CommentsContext.Provider value={commentsOnScreen}>
      <div className="project">
        <aside className="sidebar">
          <ProjectMenu project={project} />
          {showsPageList && <PageList project={project} currentPage={page} />}
          <div className="sidebar-bottom">
            <SizeSlider size={size} onChange={changeSizeWithSlider} />
          </div>
        </aside>
        {page ? (
          <PageCanvas
            project={project}
            page={page}
            scale={scale}
            canvasRef={canvasRef}
            isPictureOpenLarge={isPictureOpenLarge}
          />
        ) : (
          <PageNotFound project={project} pageSlug={route.page ?? ''} />
        )}
        {page && <CommentsPanel project={project} page={page} isPictureOpenLarge={isPictureOpenLarge} />}
        {page && <CommentsCorner project={project} page={page} />}
        {page && pictureSlug !== null && (
          <LargeView project={project} page={page} groupSlug={groupSlug} pictureSlug={pictureSlug} />
        )}
        {problem && <p className="connection-problem">{problem}</p>}
        <ResolvedNote />
      </div>
    </CommentsContext.Provider>
  )
}

// Loads the project, then reloads it whenever the server says its pictures or comments changed. A hidden tab stops
// listening, so background tabs don't hold connections, and catches up when it's shown again.
function useLiveProject(slug: string): LiveProject {
  const [state, setState] = useState<LoadedProject>({ project: null, problem: null })
  const reloadNow = useRef(async () => {})
  // A change made on this page shows as soon as it's saved, without waiting for the server's notice.
  const reloadProject = useCallback(() => reloadNow.current(), [])

  useEffect(() => {
    let isCurrent = true
    let latestRequest = 0
    let changes: EventSource | null = null

    async function reloadProject() {
      const request = ++latestRequest
      try {
        const project = await loadProject(slug)
        if (isCurrent && request === latestRequest) setState({ project, problem: null })
      } catch (error) {
        if (!isCurrent || request !== latestRequest) return
        const isUnknownProject = error instanceof ApiError && error.status === 404
        if (isUnknownProject) navigate('/', { replace: true, state: { notice: error.message } })
        else setState((previous) => ({ ...previous, problem: CANT_REACH_SCREENWALL }))
      }
    }

    function listenForChanges() {
      changes = new EventSource(projectChangesAddress(slug))
      changes.addEventListener('open', reloadProject)
      changes.addEventListener('changed', reloadProject)
      changes.addEventListener('error', () => {
        setState((previous) => ({ ...previous, problem: CANT_REACH_SCREENWALL }))
        if (changes?.readyState === EventSource.CLOSED) reloadProject()
      })
    }

    function stopListening() {
      changes?.close()
      changes = null
    }

    function followTabVisibility() {
      if (document.hidden) stopListening()
      else if (changes === null) listenForChanges()
    }

    reloadNow.current = reloadProject
    reloadProject()
    recordProjectOpened(slug).catch(() => {})
    listenForChanges()
    document.addEventListener('visibilitychange', followTabVisibility)
    return () => {
      isCurrent = false
      stopListening()
      document.removeEventListener('visibilitychange', followTabVisibility)
    }
  }, [slug])

  return { ...state, reloadProject }
}

function ProjectWithoutPages({ project, children }: { project: ProjectData; children: ReactNode }) {
  return (
    <div className="project">
      <aside className="sidebar">
        <ProjectMenu project={project} />
      </aside>
      <main className="canvas plain">{children}</main>
    </div>
  )
}

function PageList({ project, currentPage }: { project: ProjectData; currentPage: Page | null }) {
  const { foldedPages, setPageFolded } = usePageFolds(project)
  return (
    <nav className="page-list" aria-label="Pages">
      {topLevelPagesOf(project.pages).map((page) =>
        page.subPageSlugs.length === 0 ? (
          <PageLink
            key={page.slug}
            project={project}
            page={page}
            isCurrent={page === currentPage}
            comments={commentsAnywhereOnPage(project.comments, page)}
          />
        ) : (
          <PageWithSubPages
            key={page.slug}
            project={project}
            page={page}
            currentPage={currentPage}
            isFolded={foldedPages.includes(page.slug)}
            setFolded={(folded) => setPageFolded(page.slug, folded)}
          />
        ),
      )}
    </nav>
  )
}

// A page's sub-pages are listed under it, and the arrow in the sidebar's margin folds them away. Folded, the page
// shows their comment counts added to its own, and stays highlighted while one of them is open.
function PageWithSubPages(props: {
  project: ProjectData
  page: Page
  currentPage: Page | null
  isFolded: boolean
  setFolded: (folded: boolean) => void
}) {
  const { project, page, currentPage, isFolded, setFolded } = props
  const isSubPageOpen = currentPage?.parentSlug === page.slug
  const isCurrent = currentPage === page || (isFolded && isSubPageOpen)
  const comments = isFolded
    ? commentsOnPageAndItsSubPages(project.comments, page)
    : commentsAnywhereOnPage(project.comments, page)
  const foldAction = isFolded ? `Unfold ${page.label}` : `Fold ${page.label}`
  return (
    <>
      <div className="foldable-page">
        <PageLink project={project} page={page} isCurrent={isCurrent} comments={comments} />
        <button
          type="button"
          className="fold-button"
          aria-expanded={!isFolded}
          aria-label={foldAction}
          title={foldAction}
          onClick={() => setFolded(!isFolded)}
        >
          <FoldArrowIcon />
        </button>
      </div>
      {!isFolded && (
        <div className="sub-page-list">
          {subPagesOf(project.pages, page).map((subPage) => (
            <PageLink
              key={subPage.slug}
              project={project}
              page={subPage}
              isCurrent={subPage === currentPage}
              comments={commentsAnywhereOnPage(project.comments, subPage)}
            />
          ))}
        </div>
      )}
    </>
  )
}

function PageLink(props: { project: ProjectData; page: Page; isCurrent: boolean; comments: ShownComment[] }) {
  const { project, page, isCurrent, comments } = props
  return (
    <Link to={addressOf(project.slug, page.slug)} className="page-link" current={isCurrent}>
      <span className="page-link-label">{page.label}</span>
      <CommentCount openComments={countOpenComments(comments)} />
    </Link>
  )
}

// A fold made here shows at once and is saved in the background; until then, and in another project, the saved
// folds hold.
function usePageFolds(project: ProjectData): PageFolds {
  const [choice, setChoice] = useState<FoldsChoice | null>(null)
  const isChoiceForThisProject = choice?.projectSlug === project.slug
  const foldedPages = isChoiceForThisProject ? choice.foldedPages : project.foldedPages
  const setPageFolded = (pageSlug: string, folded: boolean) => {
    const otherFoldedPages = foldedPages.filter((foldedPage) => foldedPage !== pageSlug)
    const newFoldedPages = folded ? [...otherFoldedPages, pageSlug] : otherFoldedPages
    setChoice({ projectSlug: project.slug, foldedPages: newFoldedPages })
    saveFoldedPage(project.slug, pageSlug, folded).catch(() => {})
  }
  return { foldedPages, setPageFolded }
}

function SizeSlider({ size, onChange }: { size: number; onChange: (size: number) => void }) {
  const percent = Math.round(size)
  return (
    <label className="size-control">
      <span className="size-heading">
        <span>Size</span>
        <span>{percent}%</span>
      </span>
      <input
        type="range"
        min={MIN_SIZE}
        max={MAX_SIZE}
        step={1}
        value={percent}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  )
}

function PageNotFound({ project, pageSlug }: { project: ProjectData; pageSlug: string }) {
  const firstPage = project.pages[0]
  return (
    <main className="canvas plain">
      <p>There’s no page called “{pageSlug}” here any more. Its folder may have been renamed or removed.</p>
      <Link to={addressOf(project.slug, firstPage.slug)}>Go to {firstPage.label}</Link>
    </main>
  )
}

function pageHasPictures(page: Page): boolean {
  return page.loosePictures.length > 0 || page.groups.some((group) => group.pictures.length > 0)
}

// The Comments page went: its address, as an old link may still have it, opens the comment it named where it is, or
// the first page.
function useOldCommentsAddressRedirected(project: ProjectData, route: ProjectRoute, isOldCommentsAddress: boolean) {
  useEffect(() => {
    const firstPage = project.pages.at(0)
    if (!isOldCommentsAddress || !firstPage) return
    const namedComment = project.comments.find((comment) => comment.id === route.comment)
    const firstPageAddress = addressOf(project.slug, firstPage.slug)
    navigate(namedComment ? addressOfComment(project, namedComment) : firstPageAddress, { replace: true })
  }, [project, route.comment, isOldCommentsAddress])
}

function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title
  }, [title])
}

function FoldArrowIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
