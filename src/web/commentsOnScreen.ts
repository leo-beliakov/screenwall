import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { saveCommentsHidden } from './api.ts'
import type { ProjectData, ShownComment } from './api.ts'
import { addressOfComment } from './commentsOnWall.ts'
import { historyState, navigate, withComment } from './router.ts'

// What every pin, card and Comment button on a project's screen shares: the open comment, whether comments are off,
// and a way to reload the project after a change.

/** The comment state of a project's screen, shared by its pins, cards and buttons. */
export type CommentsOnScreen = {
  project: ProjectData
  openCommentId: string | null
  commentsHidden: boolean
  setCommentsHidden(hidden: boolean): void
  openComment(comment: ShownComment): void
  /** Opens the card of a comment on what's shown now, such as one just written, before it's in the project data. */
  openCommentHere(commentId: string): void
  closeComment(): void
  reloadProject(): Promise<void>
}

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

  const setCommentsHidden = useCallback(
    (hidden: boolean) => {
      setChoice({ projectSlug: project.slug, hidden })
      saveCommentsHidden(project.slug, hidden).catch(() => {})
    },
    [project.slug],
  )

  // A card on the picture or page already shown opens in place; one elsewhere opens there, and closing the large
  // view comes back here.
  const openComment = useCallback(
    (comment: ShownComment) => {
      const address = addressOfComment(project, comment)
      const isOnThisScreen = address.split('?')[0] === window.location.pathname
      const state = isOnThisScreen ? historyState() : { openedFromPage: true }
      navigate(address, { replace: isOnThisScreen, state })
    },
    [project],
  )

  const openCommentHere = useCallback((commentId: string) => {
    navigate(withComment(window.location.pathname, commentId), { replace: true, state: historyState() })
  }, [])

  const closeComment = useCallback(() => {
    navigate(window.location.pathname, { replace: true, state: historyState() })
  }, [])

  return useMemo(
    () => ({
      project,
      openCommentId,
      commentsHidden,
      setCommentsHidden,
      openComment,
      openCommentHere,
      closeComment,
      reloadProject,
    }),
    [
      project,
      openCommentId,
      commentsHidden,
      setCommentsHidden,
      openComment,
      openCommentHere,
      closeComment,
      reloadProject,
    ],
  )
}
