import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { saveCommentsHidden, setCommentDone } from './api.ts'
import type { ProjectData } from './api.ts'
import { historyState, navigate, withComment } from './router.ts'

// What every pin, card and Comment button on a project's screen shares: the open comment, whether comments are off
// and whether resolved ones show, the comment just resolved, and a way to reload the project after a change.

/** The comment state of a project's screen, shared by its pins, cards and buttons. */
export type CommentsOnScreen = {
  project: ProjectData
  openCommentId: string | null
  commentsHidden: boolean
  setCommentsHidden(hidden: boolean): void
  /** Whether the panel lists resolved comments, and their grey pins show on the wall. */
  showsResolved: boolean
  setShowsResolved(showsResolved: boolean): void
  /** Opens a comment's card where it is on what's shown now: beside its pin on the page or in the large view. */
  openCommentHere(commentId: string): void
  /** Opens a comment and brings its pin to the middle of the page, as picking it in the panel does. */
  openCommentCentered(commentId: string): void
  /** True once for the comment last opened centered, so only that opening moves the page. */
  takeCenteringOn(commentId: string): boolean
  closeComment(): void
  /** Resolves a comment and keeps it as the one just resolved, which the note at the bottom can reopen. */
  resolveComment(commentId: string): Promise<void>
  reopenComment(commentId: string): Promise<void>
  justResolved: JustResolved | null
  forgetJustResolved(): void
  reloadProject(): Promise<void>
}

/** The comment resolved last on this screen, and when, so resolving one again shows its note afresh. */
export type JustResolved = { projectSlug: string; commentId: string; resolvedAt: number }

/** Whether comments were last turned off or on on this screen, and in which project. */
type CommentsChoice = { projectSlug: string; hidden: boolean }

export const CommentsContext = createContext<CommentsOnScreen | null>(null)

export function useCommentsOnScreen(): CommentsOnScreen {
  const commentsOnScreen = useContext(CommentsContext)
  if (!commentsOnScreen) throw new Error('Comments only show inside a project.')
  return commentsOnScreen
}

/** Makes the shared comment state for a project's screen; the open comment comes from the address. */
export function useCommentsOnScreenState(
  project: ProjectData,
  openCommentId: string | null,
  reloadProject: () => Promise<void>,
): CommentsOnScreen {
  // A choice made here shows at once; until then, and in another project, the saved one holds.
  const [choice, setChoice] = useState<CommentsChoice | null>(null)
  const isChoiceForThisProject = choice?.projectSlug === project.slug
  const commentsHidden = isChoiceForThisProject ? choice.hidden : project.commentsHidden
  // A comment resolved in another project has no note here.
  const [lastResolved, setLastResolved] = useState<JustResolved | null>(null)
  const justResolved = lastResolved?.projectSlug === project.slug ? lastResolved : null
  const [showsResolved, setShowsResolved] = useState(false)
  const commentToCenterOn = useRef<string | null>(null)

  const setCommentsHidden = useCallback(
    (hidden: boolean) => {
      setChoice({ projectSlug: project.slug, hidden })
      saveCommentsHidden(project.slug, hidden).catch(() => {})
    },
    [project.slug],
  )

  const openCommentHere = useCallback((commentId: string) => {
    navigate(withComment(window.location.pathname, commentId), { replace: true, state: historyState() })
  }, [])

  const openCommentCentered = useCallback(
    (commentId: string) => {
      commentToCenterOn.current = commentId
      openCommentHere(commentId)
    },
    [openCommentHere],
  )

  const takeCenteringOn = useCallback((commentId: string) => {
    const isAsked = commentToCenterOn.current === commentId
    if (isAsked) commentToCenterOn.current = null
    return isAsked
  }, [])

  const closeComment = useCallback(() => {
    navigate(window.location.pathname, { replace: true, state: historyState() })
  }, [])

  const resolveComment = useCallback(
    async (commentId: string) => {
      await setCommentDone(project.slug, commentId, true)
      await reloadProject()
      setLastResolved({ projectSlug: project.slug, commentId, resolvedAt: Date.now() })
    },
    [project.slug, reloadProject],
  )

  const reopenComment = useCallback(
    async (commentId: string) => {
      await setCommentDone(project.slug, commentId, false)
      await reloadProject()
    },
    [project.slug, reloadProject],
  )

  const forgetJustResolved = useCallback(() => setLastResolved(null), [])

  return useMemo(
    () => ({
      project,
      openCommentId,
      commentsHidden,
      setCommentsHidden,
      showsResolved,
      setShowsResolved,
      openCommentHere,
      openCommentCentered,
      takeCenteringOn,
      closeComment,
      resolveComment,
      reopenComment,
      justResolved,
      forgetJustResolved,
      reloadProject,
    }),
    [
      project,
      openCommentId,
      commentsHidden,
      setCommentsHidden,
      showsResolved,
      openCommentHere,
      openCommentCentered,
      takeCenteringOn,
      closeComment,
      resolveComment,
      reopenComment,
      justResolved,
      forgetJustResolved,
      reloadProject,
    ],
  )
}
