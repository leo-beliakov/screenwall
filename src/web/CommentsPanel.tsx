import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { clearDoneComments } from './api.ts'
import type { Page, ProjectData, ShownComment } from './api.ts'
import { CommentCard, CommentCount, CommentIcon, isTypingIn, PinIcon, pinLookOf, useAction } from './Comments.tsx'
import { useCommentsOnScreen } from './commentsOnScreen.ts'
import {
  commentsAnywhereOnPage,
  commentsForPanel,
  countOpenComments,
  isYourTurn,
  labelsBelowPage,
  labelsOfTarget,
} from './commentsOnWall.ts'
import type { OpenCommentCount } from './commentsOnWall.ts'
import { Link } from './Link.tsx'
import { addressOf } from './router.ts'
import { fullLabelOf } from './subPages.ts'
import { formatTimeAgo } from './time.ts'
import { useNow } from './useNow.ts'

// The open page's comments: the Comments button in the window's top right corner, which shows and hides them, and the
// panel beside the page that lists them. A comment's card opens at its pin; one with no pin on the wall unfolds in the
// panel instead.

const ROW_STATUS_WORDS: Record<ShownComment['status'], string> = {
  'waiting-on-agent': 'Waiting on the agent',
  question: 'The agent asked',
  'ready-for-review': 'Ready for review',
  done: 'Resolved',
}
const NOT_ON_WALL_NOTE =
  'What these are on was renamed or removed. Each finds it again if it comes back; resolve it if it won’t.'

/** The one button for comments: pressed while the panel and the pins show, with how many are open on the page. */
export function CommentsToggle(props: { className: string; openComments?: OpenCommentCount }) {
  const { className, openComments } = props
  const { commentsHidden, setCommentsHidden, closeComment } = useCommentsOnScreen()
  // Hiding comments closes the open one too, as there's nothing left to see it beside.
  const toggleComments = () => {
    if (!commentsHidden) closeComment()
    setCommentsHidden(!commentsHidden)
  }
  return (
    <button
      type="button"
      className={`comments-toggle ${className}`}
      aria-pressed={!commentsHidden}
      title={commentsHidden ? 'Show comments' : 'Hide comments'}
      onClick={toggleComments}
    >
      <CommentIcon />
      Comments
      {openComments && <CommentCount openComments={openComments} />}
    </button>
  )
}

/** The Comments button in the window's top right corner, in the same spot whether the panel shows or not. */
export function CommentsCorner({ project, page }: { project: ProjectData; page: Page }) {
  const openComments = countOpenComments(commentsAnywhereOnPage(project.comments, page))
  return (
    <div className="comments-corner" data-keeps-comment-open>
      <CommentsToggle className="comments-corner-toggle" openComments={openComments} />
    </div>
  )
}

/** The panel beside the page with the open page's comments, while comments show. It stays open from page to page. */
export function CommentsPanel(props: { project: ProjectData; page: Page; isPictureOpenLarge: boolean }) {
  const { project, page, isPictureOpenLarge } = props
  const commentsOnScreen = useCommentsOnScreen()
  const { commentsHidden, showsResolved, setShowsResolved, openCommentId, closeComment } = commentsOnScreen
  const now = useNow()
  const lists = commentsForPanel(project, page)
  // A resolved comment that's open, like one opened by its address, stays listed until it's closed.
  const resolvedShown = showsResolved ? lists.resolved : lists.resolved.filter(({ id }) => id === openCommentId)
  const listed = [...lists.yourTurn, ...lists.waitingOnAgent, ...lists.notOnWall, ...resolvedShown]
  const openComment = listed.find(({ id }) => id === openCommentId) ?? null
  // A comment with no pin on the wall has nowhere else to open, so the panel shows it even while comments are off.
  const isOpenInPanel = openComment !== null && !openComment.isFound
  const isShown = !commentsHidden || isOpenInPanel
  // While a picture is open large, keys and clicks are the large view's.
  const answersKeysAndClicks = isShown && !isPictureOpenLarge

  // A comment picked here brings its pin to the middle of the page.
  const openFromPanel = (comment: ShownComment) => {
    if (comment.isFound) commentsOnScreen.openCommentCentered(comment.id)
    else commentsOnScreen.openCommentHere(comment.id)
  }
  const pickRow = (comment: ShownComment) => (comment.id === openCommentId ? closeComment() : openFromPanel(comment))
  useStepKeys({ comments: listed, openCommentId, openFromPanel, isActive: answersKeysAndClicks })
  useUnfoldedCommentDismissal(isOpenInPanel && answersKeysAndClicks, closeComment)
  useOpenCommentShownInPanel(isShown ? openCommentId : null)
  if (!isShown) return null

  const renderComment = (comment: ShownComment) => {
    const isOpen = comment.id === openCommentId
    const unfoldsHere = isOpen && !comment.isFound
    return (
      <li key={comment.id} data-panel-comment={comment.id}>
        {unfoldsHere ? (
          <div className="comment-card panel-thread">
            <CommentCard comment={comment} title={placeOnPage(project, page, comment)} onClose={closeComment} />
          </div>
        ) : (
          <CommentRow
            project={project}
            page={page}
            comment={comment}
            now={now}
            isOpen={isOpen}
            onClick={() => pickRow(comment)}
          />
        )}
      </li>
    )
  }

  return (
    <aside className="comments-panel" aria-label={`Comments on ${page.label}`} data-keeps-comment-open>
      <header className="comments-panel-header">
        <h2>{fullLabelOf(project.pages, page)}</h2>
      </header>
      {listed.length === 0 && <EmptyPanel project={project} page={page} hasResolved={lists.resolved.length > 0} />}
      <PanelSection title="Your turn" comments={lists.yourTurn} renderComment={renderComment} />
      <PanelSection title="Waiting on the agent" comments={lists.waitingOnAgent} renderComment={renderComment} />
      <PanelSection
        title="Not on the wall any more"
        note={NOT_ON_WALL_NOTE}
        comments={lists.notOnWall}
        renderComment={renderComment}
      />
      {showsResolved && (
        <PanelSection
          title="Resolved"
          comments={lists.resolved}
          renderComment={renderComment}
          action={<ClearResolvedButton />}
        />
      )}
      <footer className="comments-panel-footer">
        {lists.resolved.length > 0 && (
          <label className="comments-panel-filter">
            <input
              type="checkbox"
              checked={showsResolved}
              onChange={(event) => setShowsResolved(event.target.checked)}
            />
            Show resolved ({lists.resolved.length})
          </label>
        )}
        {listed.length > 1 && (
          <p className="comments-panel-keys">
            <kbd>J</kbd> <kbd>K</kbd> next and previous comment
          </p>
        )}
        {project.unreadableCommentFiles.length > 0 && <UnreadableFiles fileNames={project.unreadableCommentFiles} />}
      </footer>
    </aside>
  )
}

function PanelSection(props: {
  title: string
  note?: string
  comments: ShownComment[]
  renderComment: (comment: ShownComment) => ReactNode
  action?: ReactNode
}) {
  const { title, note, comments, renderComment, action } = props
  if (comments.length === 0) return null
  return (
    <section className="comments-panel-section">
      <div className="comments-panel-section-header">
        <h3>
          {title} <span className="comments-panel-section-count">{comments.length}</span>
        </h3>
        {action}
      </div>
      {note && <p className="comments-panel-note">{note}</p>}
      <ol className="comments-panel-list">{comments.map(renderComment)}</ol>
    </section>
  )
}

// A comment folded to a row: where it is on the page, its first message, the agent's answer while it's your turn, and
// how it stands.
function CommentRow(props: {
  project: ProjectData
  page: Page
  comment: ShownComment
  now: number
  isOpen: boolean
  onClick: () => void
}) {
  const { project, page, comment, now, isOpen, onClick } = props
  const replyCount = comment.messages.length - 1
  const lastMessage = comment.messages[comment.messages.length - 1]
  const agentAnswer = isYourTurn(comment) && lastMessage.from === 'agent' ? lastMessage.text : null
  const replies = replyCount === 0 ? null : replyCount === 1 ? '1 reply' : `${replyCount} replies`
  const meta = [ROW_STATUS_WORDS[comment.status], formatTimeAgo(lastMessage.at, now), replies]
  const isResolved = comment.status === 'done'
  const className = ['comment-row', isResolved && 'resolved', isOpen && 'open'].filter(Boolean).join(' ')

  return (
    <button type="button" className={className} aria-pressed={isOpen} onClick={onClick}>
      <span className={`comment-pin ${pinLookOf(comment)}`} aria-hidden="true">
        <PinIcon comment={comment} />
      </span>
      <span className="comment-row-text">
        <span className="comment-row-place">{placeOnPage(project, page, comment)}</span>
        <span className="comment-row-message">{comment.messages[0].text}</span>
        {agentAnswer && <span className="comment-row-answer">Agent: {agentAnswer}</span>}
        <span className="comment-row-meta">{meta.filter((part) => part !== null).join(' · ')}</span>
      </span>
    </button>
  )
}

// With nothing listed, the panel says how to start a comment and which other pages have some waiting.
function EmptyPanel({ project, page, hasResolved }: { project: ProjectData; page: Page; hasResolved: boolean }) {
  const openCommentsOn = (otherPage: Page) => countOpenComments(commentsAnywhereOnPage(project.comments, otherPage))
  const otherPages = project.pages
    .filter((otherPage) => otherPage !== page)
    .map((otherPage) => ({ otherPage, openComments: openCommentsOn(otherPage) }))
    .filter(({ openComments }) => openComments.count > 0)
  return (
    <div className="comments-panel-empty">
      <p>{hasResolved ? 'No open comments on this page.' : 'No comments on this page yet.'}</p>
      <p>Press Comment beside the page’s name or a group’s, or open a picture and press Comment.</p>
      {otherPages.length > 0 && (
        <div className="comments-panel-elsewhere">
          <p>Open on other pages:</p>
          <ul>
            {otherPages.map(({ otherPage, openComments }) => (
              <li key={otherPage.slug}>
                <Link to={addressOf(project.slug, otherPage.slug)}>{fullLabelOf(project.pages, otherPage)}</Link>
                <CommentCount openComments={openComments} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// Clear deletes every resolved comment in the project for good, on every page, so it asks first and says so.
function ClearResolvedButton() {
  const { project, reloadProject } = useCommentsOnScreen()
  const [problem, runAction] = useAction()
  const resolvedCount = project.comments.filter((comment) => comment.status === 'done').length
  const clearResolved = () =>
    runAction(async () => {
      const whatGoes = resolvedCount === 1 ? 'the resolved comment' : `all ${resolvedCount} resolved comments`
      const isSure = window.confirm(`Delete ${whatGoes} in this project, on every page? This can’t be undone.`)
      if (!isSure) return
      await clearDoneComments(project.slug)
      await reloadProject()
    })
  return (
    <>
      <button type="button" className="comments-panel-clear" onClick={clearResolved}>
        Clear
      </button>
      {problem && <p className="message-box-problem">{problem}</p>}
    </>
  )
}

// A comment file Screenwall can't read is named on every page, rather than disappearing.
function UnreadableFiles({ fileNames }: { fileNames: string[] }) {
  const isOneFile = fileNames.length === 1
  const whichFiles = isOneFile ? 'this comment file' : 'these comment files'
  const itOrThey = isOneFile ? 'it' : 'they'
  return (
    <div className="comments-panel-unreadable">
      <p>
        Screenwall can’t read {whichFiles} in <code>.screenwall/comments</code>, so {itOrThey} can’t show:
      </p>
      <ul className="unreadable-files">
        {fileNames.map((fileName) => (
          <li key={fileName}>
            <code>{fileName}</code>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Below the page's own name, as the panel is the page's; a comment from a page that went keeps its page's name.
function placeOnPage(project: ProjectData, page: Page, comment: ShownComment): string {
  const isFromThisPage = comment.target.page === page.slug
  const labels = isFromThisPage ? labelsBelowPage(project, comment.target) : labelsOfTarget(project, comment.target)
  return labels.length > 0 ? labels.join(' › ') : 'Whole page'
}

// J and K open the next and the previous comment in the panel, from the top or the bottom when none is open.
function useStepKeys(props: {
  comments: ShownComment[]
  openCommentId: string | null
  openFromPanel: (comment: ShownComment) => void
  isActive: boolean
}): void {
  const latestProps = useRef(props)
  latestProps.current = props
  const { isActive } = props
  useEffect(() => {
    if (!isActive) return
    const answerKey = (event: KeyboardEvent) => {
      const offset = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0
      const hasModifier = event.metaKey || event.ctrlKey || event.altKey
      const { comments, openCommentId, openFromPanel } = latestProps.current
      if (offset === 0 || hasModifier || isTypingIn(event.target) || comments.length === 0) return
      event.preventDefault()
      const openIndex = comments.findIndex(({ id }) => id === openCommentId)
      const fromIndex = openIndex !== -1 ? openIndex : offset === 1 ? -1 : comments.length
      openFromPanel(comments[(fromIndex + offset + comments.length) % comments.length])
    }
    window.addEventListener('keydown', answerKey)
    return () => window.removeEventListener('keydown', answerKey)
  }, [isActive])
}

// Esc, or a click away from the panel and the pins, closes a comment unfolded in the panel, as it does a card.
function useUnfoldedCommentDismissal(isActive: boolean, closeComment: () => void): void {
  useEffect(() => {
    if (!isActive) return
    const answerPointerDown = (event: PointerEvent) => {
      const target = event.target as Element
      const isOnCommentThings = target.closest('[data-keeps-comment-open], .comment-pin, .comment-card') !== null
      if (!isOnCommentThings) closeComment()
    }
    const answerKey = (event: KeyboardEvent) => {
      const isEscape = event.key === 'Escape' && !event.defaultPrevented
      if (isEscape && !isTypingIn(event.target)) closeComment()
    }
    document.addEventListener('pointerdown', answerPointerDown)
    document.addEventListener('keydown', answerKey)
    return () => {
      document.removeEventListener('pointerdown', answerPointerDown)
      document.removeEventListener('keydown', answerKey)
    }
  }, [isActive, closeComment])
}

// A comment opened from its pin on the wall comes into sight in the panel too. While the panel has the focus, the
// focus moves to the open comment's row, so J and K don't leave it on the row before.
function useOpenCommentShownInPanel(openCommentId: string | null): void {
  useEffect(() => {
    if (openCommentId === null) return
    const item = document.querySelector(`.comments-panel [data-panel-comment="${CSS.escape(openCommentId)}"]`)
    item?.scrollIntoView({ block: 'nearest' })
    const focused = document.activeElement
    const isFocusInPanel = focused instanceof HTMLElement && focused.closest('.comments-panel') !== null
    if (!isFocusInPanel) return
    const openRow = item?.querySelector<HTMLElement>('.comment-row')
    if (openRow) openRow.focus({ preventScroll: true })
    else focused.blur()
  }, [openCommentId])
}
