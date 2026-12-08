import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { ImageSize } from '../server/imageSize.ts'
import {
  addCommentMessage,
  commentCopyAddress,
  deleteCommentMessage,
  editCommentMessage,
  pictureFileAddress,
} from './api.ts'
import type { CommentMessage, CommentSpot, ShownComment } from './api.ts'
import { STATUS_WORDS } from './CommentPins.tsx'
import { useCommentsOnScreen } from './commentsOnScreen.ts'
import type { JustChanged } from './commentsOnScreen.ts'
import { findPictureOfTarget, labelsOfTarget } from './commentsOnWall.ts'
import { FloatingCard } from './FloatingCard.tsx'
import { CheckIcon, PaperPlaneIcon, PencilIcon, ReopenIcon, TrashIcon } from './icons.tsx'
import { Note } from './Note.tsx'
import { formatTimeAgo } from './time.ts'
import { describeProblem, useAction } from './useAction.ts'
import { useNow } from './useNow.ts'

// What a comment opens into: its card, with its messages and the box a reply is written in, the card a new comment is
// written in, and the note that can undo resolving or deleting one.

const UNDO_NOTE_MS = 8_000
const THUMBNAIL_WIDTH = 132
const THUMBNAIL_HEIGHT = 220

/**
 * The card a new comment is written in, beside its spot or Comment button. Send keeps it; Cancel or Esc drops it, and
 * so does a click outside it until something is typed, so a stray click can't lose what you wrote.
 */
export function NewCommentCard(props: {
  anchorSelector: string
  title: string
  className?: string
  onSend: (text: string) => Promise<void>
  onCancel: () => void
  /** Called on a click outside the card or on Esc while nothing is typed; without it, the holder answers both. */
  onDismiss?: () => void
  /** Told what's typed as it changes, for a holder that answers clicks outside the card itself. */
  onTextChange?: (text: string) => void
}) {
  const [isEmpty, setIsEmpty] = useState(true)
  const noteText = (text: string) => {
    setIsEmpty(text.trim() === '')
    props.onTextChange?.(text)
  }
  return (
    <FloatingCard
      anchorSelector={props.anchorSelector}
      className={props.className}
      onDismiss={isEmpty ? props.onDismiss : undefined}
    >
      <div className="comment-card-body">
        <div className="comment-card-heading">
          <p className="comment-card-target">{props.title}</p>
          <p className="comment-card-status">New comment</p>
        </div>
        <MessageBox
          autoFocus
          placeholder="What should change?"
          action="send"
          onSend={props.onSend}
          onCancel={props.onCancel}
          onTextChange={noteText}
        />
      </div>
    </FloatingCard>
  )
}

/** A comment's messages and what's next: reply, change or delete what the agent hasn't answered, resolve or delete it. */
export function CommentCard(props: { comment: ShownComment; title?: ReactNode; onClose?: () => void }) {
  const { comment, onClose } = props
  const { project, reloadProject, resolveComment, reopenComment, deleteComment } = useCommentsOnScreen()
  const [problem, runAction] = useAction()
  const now = useNow()
  const isResolved = comment.status === 'done'
  const isReadyForReview = comment.status === 'ready-for-review'
  const title = props.title ?? labelsOfTarget(project, comment.target).join(' › ')

  const reply = async (text: string) => {
    await addCommentMessage(project.slug, comment.id, text)
    await reloadProject()
  }
  // A resolved comment leaves the wall, so its card closes with it; the note at the bottom can bring it back.
  const resolveOrReopen = () =>
    runAction(async () => {
      if (isResolved) return reopenComment(comment.id)
      await resolveComment(comment.id)
      onClose?.()
    })
  // It goes at once, card and all; the note at the bottom can bring it back.
  const deleteThisComment = () => runAction(() => deleteComment(comment.id))

  // Esc or a click outside closes the card, so its corner holds Delete rather than Close.
  return (
    <article className="comment-card-body" data-comment-card={comment.id}>
      <header className="comment-card-header">
        <div className="comment-card-heading">
          <p className="comment-card-target">{title}</p>
          <p className="comment-card-status">{describeStatus(comment, now)}</p>
        </div>
        <div className="comment-card-actions">
          <ResolveButton isResolved={isResolved} onClick={resolveOrReopen} />
          <button
            type="button"
            className="comment-card-delete"
            aria-label="Delete comment"
            title="Delete comment"
            onClick={deleteThisComment}
          >
            <TrashIcon />
          </button>
        </div>
      </header>
      <ol className="comment-messages">
        {comment.messages.map((message) => (
          <MessageView key={message.id} comment={comment} message={message} now={now} />
        ))}
      </ol>
      {isReadyForReview && comment.copyName && <ThenAndNow comment={comment} copyName={comment.copyName} />}
      {problem && <p className="message-box-problem">{problem}</p>}
      <MessageBox
        key={comment.id}
        placeholder={isResolved ? 'Reply to reopen it' : 'Reply'}
        action="send"
        onSend={reply}
        onEscape={onClose}
      />
    </article>
  )
}

// Up at the top of the card, away from the box you reply in, so it isn't taken for a way to close the card.
function ResolveButton({ isResolved, onClick }: { isResolved: boolean; onClick: () => void }) {
  return (
    <button type="button" className="resolve-button" onClick={onClick}>
      {isResolved ? <ReopenIcon /> : <CheckIcon />}
      {isResolved ? 'Reopen' : 'Resolve'}
    </button>
  )
}

/** The note at the bottom of the window for a few seconds after resolving or deleting a comment, with Undo. */
export function UndoNote() {
  const { justChanged, forgetJustChanged } = useCommentsOnScreen()
  useEffect(() => {
    if (justChanged === null) return
    const timer = setTimeout(forgetJustChanged, UNDO_NOTE_MS)
    return () => clearTimeout(timer)
  }, [justChanged, forgetJustChanged])
  if (justChanged === null) return null
  // A new note starts without the problem an earlier one's Undo ran into.
  return <UndoNoteFor key={justChanged.changedAt} justChanged={justChanged} />
}

function UndoNoteFor({ justChanged }: { justChanged: JustChanged }) {
  const { forgetJustChanged, reopenComment, restoreComment } = useCommentsOnScreen()
  const [problem, runAction] = useAction()
  const isDeleted = justChanged.change === 'deleted'

  const undo = () =>
    runAction(async () => {
      const undoChange = isDeleted ? restoreComment : reopenComment
      await undoChange(justChanged.commentId)
      forgetJustChanged()
    })
  return (
    <div className="undo-note" role="status">
      {isDeleted ? <TrashIcon /> : <CheckIcon />}
      <span>{problem ?? (isDeleted ? 'Comment deleted' : 'Comment resolved')}</span>
      <button type="button" onClick={undo}>
        Undo
      </button>
    </div>
  )
}

function MessageView(props: { comment: ShownComment; message: CommentMessage; now: number }) {
  const { comment, message, now } = props
  const { project, reloadProject, showCommentDeleted } = useCommentsOnScreen()
  const [isEditing, setIsEditing] = useState(false)
  const [problem, runAction] = useAction()
  const canChange = comment.changeableMessageIds.includes(message.id)
  const isOnlyMessage = comment.messages.length === 1
  const author = message.from === 'you' ? 'You' : 'Agent'
  const notes = [
    formatTimeAgo(message.at, now),
    message.editedAt !== null ? 'edited' : null,
    message.isReadyForReview ? 'ready for review' : null,
  ]

  const saveEdit = async (text: string) => {
    await editCommentMessage(project.slug, comment.id, message.id, text)
    await reloadProject()
    setIsEditing(false)
  }
  // The only message is the whole comment, so deleting it deletes the comment, and Undo can bring it back.
  const deleteMessage = () =>
    runAction(async () => {
      await deleteCommentMessage(project.slug, comment.id, message.id)
      if (isOnlyMessage) return showCommentDeleted(comment.id)
      await reloadProject()
    })

  return (
    <li className={`comment-message from-${message.from}`}>
      <div className="comment-message-top">
        <p className="comment-message-heading">
          <strong>{author}</strong> {notes.filter((note) => note !== null).join(' · ')}
        </p>
        {canChange && !isEditing && <MessageActions onEdit={() => setIsEditing(true)} onDelete={deleteMessage} />}
      </div>
      {isEditing ? (
        <MessageBox
          autoFocus
          initialText={message.text}
          action="save"
          onSend={saveEdit}
          onCancel={() => setIsEditing(false)}
        />
      ) : (
        <Note text={message.text} className="note comment-text" />
      )}
      {problem && <p className="message-box-problem">{problem}</p>}
    </li>
  )
}

// Small icons that show while the pointer is on the message, so a short message stays short.
function MessageActions(props: { onEdit: () => void; onDelete: () => void }) {
  return (
    <span className="message-actions">
      <button type="button" className="message-action" title="Edit" aria-label="Edit" onClick={props.onEdit}>
        <PencilIcon />
      </button>
      <button type="button" className="message-action" title="Delete" aria-label="Delete" onClick={props.onDelete}>
        <TrashIcon />
      </button>
    </span>
  )
}

// A text box that sends on Enter and starts a new line on Shift+Enter, with Send, or Save, as a button inside it. Esc
// cancels, or, without a Cancel button, calls onEscape. What you typed stays if sending fails, with the reason under it.
function MessageBox(props: {
  initialText?: string
  placeholder?: string
  action: 'send' | 'save'
  autoFocus?: boolean
  onSend: (text: string) => Promise<void>
  onCancel?: () => void
  onEscape?: () => void
  onTextChange?: (text: string) => void
}) {
  const { onSend, onCancel, onTextChange } = props
  const onEscape = onCancel ?? props.onEscape
  const [text, setText] = useState(props.initialText ?? '')
  const [isSending, setIsSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const isEmpty = text.trim() === ''
  const actionLabel = props.action === 'save' ? 'Save' : 'Send'

  const changeText = (newText: string) => {
    setText(newText)
    onTextChange?.(newText)
  }
  const send = async () => {
    if (isEmpty || isSending) return
    setIsSending(true)
    setProblem(null)
    try {
      await onSend(text)
      changeText('')
    } catch (error) {
      setProblem(describeProblem(error))
    } finally {
      setIsSending(false)
    }
  }
  const answerKey = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const isSendKey = event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing
    const isEscapeKey = event.key === 'Escape' && onEscape !== undefined
    if (isSendKey) {
      event.preventDefault()
      send()
    }
    if (isEscapeKey) {
      event.preventDefault()
      event.stopPropagation()
      onEscape()
    }
  }

  return (
    <form
      className="message-box"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <div className="message-box-field">
        <textarea
          value={text}
          placeholder={props.placeholder}
          autoFocus={props.autoFocus}
          rows={1}
          onChange={(event) => changeText(event.target.value)}
          onKeyDown={answerKey}
        />
        <button
          type="submit"
          className="message-box-send"
          aria-label={actionLabel}
          title={`${actionLabel} (Enter)`}
          disabled={isEmpty || isSending}
        >
          {props.action === 'save' ? <CheckIcon /> : <PaperPlaneIcon />}
        </button>
      </div>
      {problem && <p className="message-box-problem">{problem}</p>}
      {onCancel && (
        <div className="message-box-actions">
          <button type="button" className="button quiet" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
    </form>
  )
}

// The picture when the comment was written and as it is now, side by side, each at the comment's spot.
function ThenAndNow({ comment, copyName }: { comment: ShownComment; copyName: string }) {
  const { project } = useCommentsOnScreen()
  const pictureNow = findPictureOfTarget(project, comment.target)
  return (
    <div className="then-and-now">
      <Thumbnail
        caption="Then"
        address={commentCopyAddress(project.slug, copyName)}
        size={comment.sizeThen}
        spot={comment.spot}
      />
      {pictureNow ? (
        <Thumbnail
          caption="Now"
          address={pictureFileAddress(project.slug, pictureNow)}
          size={pictureNow.size}
          spot={comment.spot}
        />
      ) : (
        <figure className="thumbnail">
          <figcaption>Now</figcaption>
          <p className="thumbnail-missing">Not on the wall</p>
        </figure>
      )}
    </div>
  )
}

// A long picture shows the part around the spot.
function Thumbnail(props: { caption: string; address: string; size: ImageSize | null; spot: CommentSpot | null }) {
  const { caption, address, size, spot } = props
  const shownHeight = size ? Math.round((THUMBNAIL_WIDTH * size.height) / size.width) : null
  const spotLeft = spot ? spot.across * THUMBNAIL_WIDTH : 0
  const spotTop = spot ? spot.down * THUMBNAIL_WIDTH : 0
  const hiddenBelow = shownHeight === null ? 0 : Math.max(0, shownHeight - THUMBNAIL_HEIGHT)
  const scrolledDown = clamp(spotTop - THUMBNAIL_HEIGHT / 2, 0, hiddenBelow)
  return (
    <figure className="thumbnail">
      <figcaption>{caption}</figcaption>
      <div className="thumbnail-window">
        <div className="thumbnail-picture" style={{ transform: `translateY(${-scrolledDown}px)` }}>
          <img src={address} width={THUMBNAIL_WIDTH} height={shownHeight ?? undefined} alt="" />
          {spot && <span className="thumbnail-spot" style={{ left: spotLeft, top: spotTop }} />}
        </div>
      </div>
    </figure>
  )
}

// "Agent read this 4 minutes ago" shows while the comment waits on the agent and an agent has read it as it is.
function describeStatus(comment: ShownComment, now: number): string {
  const agentReadAt = comment.isReadByAgent ? (comment.agentRead?.at ?? null) : null
  const isWaitingOnAgent = comment.status === 'waiting-on-agent'
  const showsReadNote = isWaitingOnAgent && agentReadAt !== null
  const readNote = showsReadNote ? ` · Agent read this ${formatTimeAgo(agentReadAt, now)}` : ''
  const whereItIs = comment.isFound ? '' : ' · Not on the wall any more'
  return `${STATUS_WORDS[comment.status]}${readNote}${whereItIs}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
