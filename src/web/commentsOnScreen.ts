import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import {
  deleteComment as deleteCommentOnServer,
  restoreDeletedComment,
  saveCommentsHidden,
  setCommentDone,
} from './api.ts'
import type { ProjectData } from './api.ts'
import { historyState, navigate, withComment } from './router.ts'

// What every pin, card and Comment button on a project's screen shares: the open comment, whether comments are off
// and whether resolved ones show, the comment just resolved or deleted, and a way to reload the project after a change.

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
  /** Resolves a comment and keeps it as the one just changed, which the note at the bottom can reopen. */
  resolveComment(commentId: string): Promise<void>
  reopenComment(commentId: string): Promise<void>
  /** Deletes a whole comment, replies and all, and closes it; the note at the bottom can bring it back. */
  deleteComment(commentId: string): Promise<void>
  /** Closes a comment that was just deleted, and shows the note at the bottom that can bring it back. */
  showCommentDeleted(commentId: string): Promise<void>
  restoreComment(commentId: string): Promise<void>
  justChanged: JustChanged | null
  forgetJustChanged(): void
  reloadProject(): Promise<void>
}

/** The comment resolved or deleted last on this screen, and when, so doing it again shows its note afresh. */
export type JustChanged = { commentId: string; change: 'resolved' | 'deleted'; changedAt: number }

export const CommentsContext = createContext<CommentsOnScreen | null>(null)

export function useCommentsOnScreen(): CommentsOnScreen {
  const commentsOnScreen = useContext(CommentsContext)
  if (!commentsOnScreen) throw new Error('Comments only show inside a project.')
  return commentsOnScreen
}

/**
 * Makes the shared comment state for a project's screen; the open comment comes from the address. The screen starts
 * afresh in each project, so none of this carries over from another one.
 */
export function useCommentsOnScreenState(
  project: ProjectData,
  openCommentId: string | null,
  reloadProject: () => Promise<void>,
): CommentsOnScreen {
  // A choice made here shows at once; until then, the saved one holds.
  const [commentsHiddenHere, setCommentsHiddenHere] = useState<boolean | null>(null)
  const commentsHidden = commentsHiddenHere ?? project.commentsHidden
  const [justChanged, setJustChanged] = useState<JustChanged | null>(null)
  const [showsResolved, setShowsResolved] = useState(false)
  const commentToCenterOn = useRef<string | null>(null)

  const setCommentsHidden = useCallback(
    (hidden: boolean) => {
      setCommentsHiddenHere(hidden)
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
      setJustChanged({ commentId, change: 'resolved', changedAt: Date.now() })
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

  const showCommentDeleted = useCallback(
    async (commentId: string) => {
      if (commentId === openCommentId) closeComment()
      await reloadProject()
      setJustChanged({ commentId, change: 'deleted', changedAt: Date.now() })
    },
    [openCommentId, closeComment, reloadProject],
  )

  const deleteComment = useCallback(
    async (commentId: string) => {
      await deleteCommentOnServer(project.slug, commentId)
      await showCommentDeleted(commentId)
    },
    [project.slug, showCommentDeleted],
  )

  const restoreComment = useCallback(
    async (commentId: string) => {
      await restoreDeletedComment(project.slug, commentId)
      await reloadProject()
    },
    [project.slug, reloadProject],
  )

  const forgetJustChanged = useCallback(() => setJustChanged(null), [])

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
      deleteComment,
      showCommentDeleted,
      restoreComment,
      justChanged,
      forgetJustChanged,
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
      deleteComment,
      showCommentDeleted,
      restoreComment,
      justChanged,
      forgetJustChanged,
      reloadProject,
    ],
  )
}
