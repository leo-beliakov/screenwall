import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { clearDoneComments } from './api.ts'
import type { ProjectData, ShownComment } from './api.ts'
import { CommentCard, useAction } from './Comments.tsx'
import { useCommentsOnScreen } from './commentsOnScreen.ts'
import { addressOfComment, isYourTurn, labelsOfTarget } from './commentsOnWall.ts'
import { Link } from './Link.tsx'

// Every comment in the project on one page, in the order of the wall, whether or not comments are off: your turn first,
// then what waits on the agent, what isn't on the wall any more, and what's resolved.

const NOT_FOUND_NOTE =
  'What these comments are on was renamed or removed. Each one finds it again if it comes back; ' +
  'resolve it if it won’t.'

export function CommentsPage({ project }: { project: ProjectData }) {
  const { openCommentId } = useCommentsOnScreen()
  const openComments = project.comments.filter((comment) => comment.status !== 'done')
  const foundComments = openComments.filter((comment) => comment.isFound)
  const yourTurn = foundComments.filter(isYourTurn)
  const waitingOnAgent = foundComments.filter((comment) => !isYourTurn(comment))
  const notFound = openComments.filter((comment) => !comment.isFound)
  const resolved = project.comments.filter((comment) => comment.status === 'done')
  const hasComments = project.comments.length > 0
  const hasUnreadableFiles = project.unreadableCommentFiles.length > 0
  useOpenCardScrolledIntoSight(openCommentId)

  return (
    <main className="canvas">
      <div className="canvas-content comments-page">
        <header className="page-header">
          <h1 className="page-title">Comments</h1>
          <p className="made">
            An agent takes the ones waiting on it when you ask it to “address the Screenwall comments”.
          </p>
        </header>
        {!hasComments && <NoCommentsYet />}
        {hasUnreadableFiles && <UnreadableFiles fileNames={project.unreadableCommentFiles} />}
        <CommentList title="Your turn" comments={yourTurn} />
        <CommentList title="Waiting on the agent" comments={waitingOnAgent} />
        <CommentList title="Not found" comments={notFound} note={NOT_FOUND_NOTE} />
        <ResolvedList comments={resolved} />
      </div>
    </main>
  )
}

function CommentList(props: { title: string; comments: ShownComment[]; note?: string; action?: ReactNode }) {
  const { title, comments, note, action } = props
  const { openCommentId } = useCommentsOnScreen()
  if (comments.length === 0) return null
  return (
    <section className="comment-section">
      <div className="comment-section-header">
        <h2 className="group-title">
          {title} <span className="comment-section-count">{comments.length}</span>
        </h2>
        {action}
      </div>
      {note && <p className="quiet-line">{note}</p>}
      <ol className="comment-section-list">
        {comments.map((comment) => (
          <CommentInList key={comment.id} comment={comment} isOpen={comment.id === openCommentId} />
        ))}
      </ol>
    </section>
  )
}

// Clear deletes every resolved comment for good, so it asks first.
function ResolvedList({ comments }: { comments: ShownComment[] }) {
  const { project, reloadProject } = useCommentsOnScreen()
  const [problem, runAction] = useAction()
  const clearResolved = () =>
    runAction(async () => {
      const whatGoes = comments.length === 1 ? 'the resolved comment' : `all ${comments.length} resolved comments`
      const isSure = window.confirm(`Delete ${whatGoes}? This can’t be undone.`)
      if (!isSure) return
      await clearDoneComments(project.slug)
      await reloadProject()
    })
  const clearButton = (
    <button type="button" className="button" onClick={clearResolved}>
      Clear
    </button>
  )
  return (
    <>
      <CommentList title="Resolved" comments={comments} action={clearButton} />
      {problem && <p className="message-box-problem">{problem}</p>}
    </>
  )
}

// The title links to the comment on the wall, with its card open, and Back comes back here.
function CommentInList({ comment, isOpen }: { comment: ShownComment; isOpen: boolean }) {
  const { project } = useCommentsOnScreen()
  const labels = labelsOfTarget(project, comment.target).join(' › ')
  const title = comment.isFound ? (
    <Link to={addressOfComment(project, comment)} state={{ openedFromPage: true }}>
      {labels}
    </Link>
  ) : (
    labels
  )
  return (
    <li className={isOpen ? 'comment-card inline highlighted' : 'comment-card inline'}>
      <CommentCard comment={comment} title={title} />
    </li>
  )
}

function NoCommentsYet() {
  return (
    <p className="quiet-line">
      No comments yet. To leave one, open a picture and press Comment, or press Comment next to a page’s or
      group’s name.
    </p>
  )
}

function UnreadableFiles({ fileNames }: { fileNames: string[] }) {
  const isOneFile = fileNames.length === 1
  const whichFiles = isOneFile ? 'this comment file' : 'these comment files'
  const itOrThey = isOneFile ? 'it' : 'they'
  return (
    <section className="comment-section">
      <p className="quiet-line">
        Screenwall can’t read {whichFiles} in <code>.screenwall/comments</code>, so {itOrThey} can’t show here:
      </p>
      <ul className="unreadable-files">
        {fileNames.map((fileName) => (
          <li key={fileName}>
            <code>{fileName}</code>
          </li>
        ))}
      </ul>
    </section>
  )
}

// A comment opened by its address may be further down the list.
function useOpenCardScrolledIntoSight(openCommentId: string | null): void {
  useEffect(() => {
    if (openCommentId === null) return
    const card = document.querySelector(`[data-comment-card="${CSS.escape(openCommentId)}"]`)
    card?.scrollIntoView({ block: 'nearest' })
  }, [openCommentId])
}
