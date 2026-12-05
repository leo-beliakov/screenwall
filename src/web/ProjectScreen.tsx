import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ApiError, loadProject, projectChangesAddress, recordProjectOpened } from './api.ts'
import type { Page, ProjectData } from './api.ts'
import { CommentIcon } from './Comments.tsx'
import { CommentsContext, useCommentsOnScreen, useCommentsOnScreenState } from './commentsOnScreen.ts'
import { commentsAnywhereOnPage, countOpenComments } from './commentsOnWall.ts'
import type { OpenCommentCount } from './commentsOnWall.ts'
import { CommentsPage } from './CommentsPage.tsx'
import { EmptyProject } from './EmptyProject.tsx'
import { LargeView } from './LargeView.tsx'
import { Link } from './Link.tsx'
import { PageCanvas } from './PageCanvas.tsx'
import { MAX_SIZE, MIN_SIZE, usePictureSize, usePinch, useZoomAnchor } from './pictureSize.ts'
import { ProjectMenu } from './ProjectMenu.tsx'
import { addressOf, navigate } from './router.ts'
import type { ProjectRoute } from './router.ts'

// A project: the list of pages on the left, the open page on the canvas, and the picture open large, if any. The
// Comments page takes the canvas's place when it's open.

type LoadedProject = { project: ProjectData | null; problem: string | null }

/** The project as loaded, kept up to date with the server, and a way to load it again at once after a change. */
type LiveProject = LoadedProject & { reloadProject: () => Promise<void> }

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
  const isCommentsPage = route.page === project.commentsPageSlug
  const page = isCommentsPage ? null : findPage(project.pages, route.page)
  const isPictureOpenLarge = page !== null && route.picture !== null
  const commentsOnScreen = useCommentsOnScreenState(project, route.comment, reloadProject)
  usePinch((factor, clientX, clientY) => {
    // A picture open large takes the pinch itself; the page behind it keeps its size. The Comments page has no
    // pictures to size.
    if (isPictureOpenLarge || isCommentsPage) return
    rememberZoomAnchor(clientX, clientY)
    changeSize((previous) => previous * factor)
  })
  const hasPictures = project.pages.some(pageHasPictures)
  const hasCommentsNotDone = project.comments.some((comment) => comment.status !== 'done')
  const screenName = isCommentsPage ? 'Comments' : page?.label
  useDocumentTitle(screenName ? `${screenName} – ${project.name}` : project.name)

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
  const changeSizeWithSlider = (value: number) => {
    rememberZoomAnchor()
    changeSize(() => value)
  }

  // With one page, the page list only shows on the Comments page, as the way back.
  const showsPageList = project.pages.length > 1 || isCommentsPage

  return (
    <CommentsContext.Provider value={commentsOnScreen}>
      <div className="project">
        <aside className="sidebar">
          <ProjectMenu project={project} />
          {showsPageList && <PageList project={project} currentPage={page} />}
          <div className="sidebar-bottom">
            <CommentsLink project={project} isCurrent={isCommentsPage} />
            {hasCommentsNotDone && <PinsToggle />}
            {!isCommentsPage && <SizeSlider size={size} onChange={changeSizeWithSlider} />}
          </div>
        </aside>
        {isCommentsPage ? (
          <CommentsPage project={project} />
        ) : page ? (
          <PageCanvas project={project} page={page} scale={scale} canvasRef={canvasRef} />
        ) : (
          <PageNotFound project={project} pageSlug={route.page ?? ''} />
        )}
        {page && route.picture !== null && (
          <LargeView project={project} page={page} groupSlug={route.group} pictureSlug={route.picture} />
        )}
        {problem && <p className="connection-problem">{problem}</p>}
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
  return (
    <nav className="page-list" aria-label="Pages">
      {project.pages.map((page) => (
        <Link
          key={page.slug}
          to={addressOf(project.slug, page.slug)}
          className="page-link"
          current={page === currentPage}
        >
          <span className="page-link-label">{page.label}</span>
          <CommentCount openComments={countOpenComments(commentsAnywhereOnPage(project.comments, page))} />
        </Link>
      ))}
    </nav>
  )
}

function CommentsLink({ project, isCurrent }: { project: ProjectData; isCurrent: boolean }) {
  return (
    <Link
      to={addressOf(project.slug, project.commentsPageSlug)}
      className="page-link comments-link"
      current={isCurrent}
    >
      <span className="page-link-label">
        <CommentIcon />
        Comments
      </span>
      <CommentCount openComments={countOpenComments(project.comments)} />
    </Link>
  )
}

// Hollow while every comment waits on the agent, filled once any of them is your turn.
function CommentCount({ openComments }: { openComments: OpenCommentCount }) {
  const { count, isAnyYourTurn } = openComments
  if (count === 0) return null
  const comments = count === 1 ? '1 comment' : `${count} comments`
  const yourTurnNote = isAnyYourTurn ? ', your turn' : ''
  const className = isAnyYourTurn ? 'comment-count your-turn' : 'comment-count'
  return (
    <span className={className} title={`${comments} not done${yourTurnNote}`}>
      {count}
    </span>
  )
}

function PinsToggle() {
  const { pinsHidden, setPinsHidden } = useCommentsOnScreen()
  return (
    <label className="pins-toggle">
      <input type="checkbox" checked={!pinsHidden} onChange={(event) => setPinsHidden(!event.target.checked)} />
      Show pins
    </label>
  )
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

function findPage(pages: Page[], pageSlug: string | null): Page | null {
  if (pageSlug === null) return pages[0] ?? null
  const exactMatch = pages.find((page) => page.slug === pageSlug)
  const caseInsensitiveMatch = pages.find((page) => page.slug.toLowerCase() === pageSlug.toLowerCase())
  return exactMatch ?? caseInsensitiveMatch ?? null
}

function pageHasPictures(page: Page): boolean {
  return page.loosePictures.length > 0 || page.groups.some((group) => group.pictures.length > 0)
}

function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title
  }, [title])
}
