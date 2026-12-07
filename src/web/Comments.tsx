import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import {
  addCommentMessage,
  commentCopyAddress,
  deleteComment,
  deleteCommentMessage,
  editCommentMessage,
  pictureFileAddress,
} from './api.ts'
import type { CommentMessage, CommentSpot, Picture, ShownComment } from './api.ts'
import { useCommentsOnScreen } from './commentsOnScreen.ts'
import { findPictureOfTarget, labelsOfTarget } from './commentsOnWall.ts'
import type { OpenCommentCount } from './commentsOnWall.ts'
import { Note } from './Note.tsx'
import { isPlainLeftClick } from './router.ts'
import { formatTimeAgo } from './time.ts'
import { useNow } from './useNow.ts'

// Comments on the wall: pins at their spots, the card a pin opens beside it, and the box a comment is written in.

/** Where a floating card sits in the window. */
type CardPosition = { left: number; top: number }

/** Which side of its pin or button a floating card is on. */
type CardSide = 'right' | 'left' | 'below'

/** Where a floating card sits, and on which side of its pin or button. */
type CardPlacement = CardPosition & { side: CardSide }

/** A box in the window, like a pin's. */
type Box = { left: number; right: number; top: number; bottom: number }

/** A picture's size in pixels, when it's known. */
type PictureSize = { width: number; height: number } | null

const STATUS_WORDS: Record<ShownComment['status'], string> = {
  'waiting-on-agent': 'Waiting on the agent',
  question: 'Your turn: the agent answered',
  'ready-for-review': 'Your turn: ready for review',
  done: 'Resolved',
}
const RESOLVED_NOTE_MS = 8_000
const CARD_GAP = 12
const WINDOW_MARGIN = 12
const FRAMES_STILL_TO_LAND = 3
const LONGEST_WAIT_TO_LAND_MS = 1_200
const THUMBNAIL_WIDTH = 132
const THUMBNAIL_HEIGHT = 220

export function pinSelector(commentId: string): string {
  return `[data-comment-pin="${CSS.escape(commentId)}"]`
}

export function commentAnchorSelector(anchorId: string): string {
  return `[data-comment-anchor="${CSS.escape(anchorId)}"]`
}

/** The pins on a picture, over it at their spots, with the pin of a comment being written, if there is one. */
export function PicturePins(props: {
  comments: ShownComment[]
  draftSpot?: CommentSpot | null
  isInsideLink?: boolean
}) {
  const { comments, draftSpot = null, isInsideLink = false } = props
  const pinnedComments = comments.filter((comment) => comment.spot !== null)
  if (pinnedComments.length === 0 && draftSpot === null) return null
  return (
    <span className="comment-pins">
      {pinnedComments.map((comment) => (
        <CommentPin
          key={comment.id}
          comment={comment}
          isInsideLink={isInsideLink}
          style={pinPositionStyle(comment.spot as CommentSpot)}
        />
      ))}
      {draftSpot && (
        <span className="comment-pin waiting draft" data-comment-pin="draft" style={pinPositionStyle(draftSpot)} />
      )}
    </span>
  )
}

/** The pins of a group's or page's own comments, next to its name. */
export function PinsBesideName({ comments }: { comments: ShownComment[] }) {
  if (comments.length === 0) return null
  return (
    <span className="name-pins">
      {comments.map((comment) => (
        <CommentPin key={comment.id} comment={comment} />
      ))}
    </span>
  )
}

/** The Comment button next to a group's or page's name. A new comment's card opens beside it. */
export function CommentButton({ anchorId, onClick }: { anchorId: string; onClick: () => void }) {
  return (
    <button type="button" className="comment-button" data-comment-anchor={anchorId} onClick={onClick}>
      <CommentIcon />
      Comment
    </button>
  )
}

// Hollow while every comment waits on the agent, filled once any of them is your turn.
export function CommentCount({ openComments }: { openComments: OpenCommentCount }) {
  const { count, isAnyYourTurn } = openComments
  if (count === 0) return null
  const comments = count === 1 ? '1 comment' : `${count} comments`
  const yourTurnNote = isAnyYourTurn ? ', your turn' : ''
  const className = isAnyYourTurn ? 'comment-count your-turn' : 'comment-count'
  return (
    <span className={className} title={`${comments} not resolved${yourTurnNote}`}>
      {count}
    </span>
  )
}

// Filled is your turn: a check for ready for review, a question mark for an answer. Hollow waits on the agent, with
// three dots once an agent has read it. Inside a picture's link it's a span, as a link can't hold a button, and a click
// on it opens the card on the page rather than the picture large. A click on the open comment's pin closes its card.
function CommentPin(props: { comment: ShownComment; isInsideLink?: boolean; style?: CSSProperties }) {
  const { comment, isInsideLink = false, style } = props
  const { openCommentId, openCommentHere, closeComment } = useCommentsOnScreen()
  const isOpen = openCommentId === comment.id
  const label = describePin(comment)
  const openOrCloseThisComment = (event: React.MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    if (isOpen) closeComment()
    else openCommentHere(comment.id)
  }
  const pinProps = {
    className: `comment-pin ${pinLookOf(comment)}`,
    'data-comment-pin': comment.id,
    'data-open': isOpen ? '' : undefined,
    title: label,
    style,
    onClick: openOrCloseThisComment,
  }

  if (isInsideLink) {
    return (
      <span {...pinProps} aria-hidden="true">
        <PinIcon comment={comment} />
      </span>
    )
  }
  return (
    <button type="button" {...pinProps} aria-label={label} aria-expanded={isOpen}>
      <PinIcon comment={comment} />
    </button>
  )
}

export function PinIcon({ comment }: { comment: ShownComment }) {
  if (comment.status === 'ready-for-review' || comment.status === 'done') return <CheckIcon />
  if (comment.status === 'question') return <span className="pin-mark">?</span>
  return comment.isReadByAgent ? <DotsIcon /> : null
}

/** A card that floats beside a pin or button, on whichever side has room, and follows it as the page scrolls. */
export function FloatingCard(props: {
  anchorSelector: string
  className?: string
  /** Called on a click outside the card or on Esc; without it, whatever holds the card handles both. */
  onDismiss?: () => void
  children: ReactNode
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const position = useFloatingPosition(cardRef, props.anchorSelector)
  useDismissal(cardRef, props.onDismiss)
  const className = ['comment-card', 'floating', props.className].filter(Boolean).join(' ')
  return (
    <div ref={cardRef} className={className} style={position} role="dialog" aria-label="Comment">
      {props.children}
    </div>
  )
}

/** The card a new comment is written in, beside its spot or Comment button. Send keeps it; Cancel or Esc drops it. */
export function NewCommentCard(props: {
  anchorSelector: string
  title: string
  className?: string
  onSend: (text: string) => Promise<void>
  onCancel: () => void
}) {
  return (
    <FloatingCard anchorSelector={props.anchorSelector} className={props.className}>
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
        />
      </div>
    </FloatingCard>
  )
}

/** A comment's messages and what's next: reply, change or delete what the agent hasn't answered, resolve or delete it. */
export function CommentCard(props: { comment: ShownComment; title?: ReactNode; onClose?: () => void }) {
  const { comment, onClose } = props
  const { project, reloadProject, resolveComment, reopenComment } = useCommentsOnScreen()
  const [problem, runAction] = useAction()
  const now = useNow()
  const isResolved = comment.status === 'done'
  const isReadyForReview = comment.status === 'ready-for-review'
  const title = props.title ?? labelsOfTarget(project, comment.target).join(' › ')
  const hasReplies = comment.messages.length > 1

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
  // The whole comment goes, replies and all, and there's no Undo, so it asks first.
  const deleteCommentAfterAsking = () =>
    runAction(async () => {
      const question = hasReplies ? 'Delete this comment and its replies?' : 'Delete this comment?'
      if (!window.confirm(question)) return
      await deleteComment(project.slug, comment.id)
      onClose?.()
      await reloadProject()
    })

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
            onClick={deleteCommentAfterAsking}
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

/** The note at the bottom of the window for a few seconds after resolving a comment, with Undo to reopen it. */
export function ResolvedNote() {
  const { justResolved, forgetJustResolved, reopenComment } = useCommentsOnScreen()
  const [problem, runAction] = useAction()
  useEffect(() => {
    if (justResolved === null) return
    const timer = setTimeout(forgetJustResolved, RESOLVED_NOTE_MS)
    return () => clearTimeout(timer)
  }, [justResolved, forgetJustResolved])
  if (justResolved === null) return null

  const undo = () =>
    runAction(async () => {
      await reopenComment(justResolved.commentId)
      forgetJustResolved()
    })
  return (
    <div className="resolved-note" role="status">
      <CheckIcon />
      <span>{problem ?? 'Comment resolved'}</span>
      <button type="button" onClick={undo}>
        Undo
      </button>
    </div>
  )
}

function MessageView(props: { comment: ShownComment; message: CommentMessage; now: number }) {
  const { comment, message, now } = props
  const { project, reloadProject, closeComment } = useCommentsOnScreen()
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
  // The only message is the whole comment, so deleting it deletes the comment, after asking.
  const deleteMessage = () =>
    runAction(async () => {
      const isSure = !isOnlyMessage || window.confirm('Delete this comment?')
      if (!isSure) return
      await deleteCommentMessage(project.slug, comment.id, message.id)
      if (isOnlyMessage) closeComment()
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
}) {
  const { onSend, onCancel } = props
  const onEscape = onCancel ?? props.onEscape
  const [text, setText] = useState(props.initialText ?? '')
  const [isSending, setIsSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const isEmpty = text.trim() === ''
  const actionLabel = props.action === 'save' ? 'Save' : 'Send'

  const send = async () => {
    if (isEmpty || isSending) return
    setIsSending(true)
    setProblem(null)
    try {
      await onSend(text)
      setText('')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That didn’t work.')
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
          onChange={(event) => setText(event.target.value)}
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
          size={sizeOf(pictureNow)}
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
function Thumbnail(props: { caption: string; address: string; size: PictureSize; spot: CommentSpot | null }) {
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

/** Where a pin sits on its picture: across in shares of the width, down in widths of the picture (see the styles). */
function pinPositionStyle(spot: CommentSpot): CSSProperties {
  return { '--across': spot.across, '--down': spot.down } as CSSProperties
}

export function pinLookOf(comment: ShownComment): string {
  if (comment.status === 'done') return 'done'
  return comment.status === 'waiting-on-agent' ? 'waiting' : 'your-turn'
}

function describePin(comment: ShownComment): string {
  const firstLine = comment.messages[0].text.split('\n')[0]
  return `${STATUS_WORDS[comment.status]}: ${firstLine}`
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

function sizeOf(picture: Picture): PictureSize {
  const isSizeKnown = picture.width !== null && picture.height !== null
  return isSizeKnown ? { width: picture.width as number, height: picture.height as number } : null
}

// Placed again after every render, since a reload can move the pin without anything scrolling, and whenever
// something scrolls, the window, the card or what the pin sits on changes size, or something animates. It shows once
// its pin has landed, like one the page scrolls to, and from then on keeps to its side while that side has room.
function useFloatingPosition(cardRef: RefObject<HTMLElement | null>, anchorSelector: string): CSSProperties {
  const [position, setPosition] = useState<CardPosition | null>(null)
  const hasLanded = useHasAnchorLanded(anchorSelector)
  const sideShown = useRef<CardSide | null>(null)

  const placeCardNow = useCallback(() => {
    const card = cardRef.current
    if (!card) return
    // Until the pin lands, the side is picked afresh, so the card shows on the best side for where the pin ends up.
    const keptSide = hasLanded ? sideShown.current : null
    const placement = positionBeside(card, document.querySelector(anchorSelector), keptSide)
    sideShown.current = placement.side
    const nextPosition = { left: placement.left, top: placement.top }
    setPosition((previous) => (isSamePosition(previous, nextPosition) ? previous : nextPosition))
  }, [cardRef, anchorSelector, hasLanded])

  useLayoutEffect(placeCardNow)

  useEffect(() => {
    let frame = 0
    const placeCardSoon = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(placeCardNow)
    }
    // A pinch resizes the picture under a pin without scrolling anything, so the pin's surroundings are watched too.
    const observer = new ResizeObserver(placeCardSoon)
    const anchorSurroundings = document.querySelector(anchorSelector)?.parentElement
    if (cardRef.current) observer.observe(cardRef.current)
    if (anchorSurroundings) observer.observe(anchorSurroundings)
    window.addEventListener('scroll', placeCardSoon, true)
    window.addEventListener('resize', placeCardSoon)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', placeCardSoon, true)
      window.removeEventListener('resize', placeCardSoon)
    }
  }, [cardRef, anchorSelector, placeCardNow])

  // A pin can be in flight, like on a picture growing out of its tile, so the card follows it until it lands.
  useEffect(() => {
    let frame = 0
    const followWhileAnimating = () => {
      placeCardNow()
      if (isAnythingAnimating()) frame = requestAnimationFrame(followWhileAnimating)
    }
    if (isAnythingAnimating()) frame = requestAnimationFrame(followWhileAnimating)
    return () => cancelAnimationFrame(frame)
  })

  // Until its pin lands, the card is see-through rather than hidden, so its text box can take focus as it appears. It
  // fades in when it shows but goes at once, so it never fades out with the next comment already in it.
  if (position === null || !hasLanded) {
    return { ...(position ?? { left: 0, top: 0 }), opacity: 0, pointerEvents: 'none', transition: 'none' }
  }
  return position
}

// A pin has landed once it stays put for a few frames, like one the page has finished scrolling to; a pin that pulses
// or grows on hover stays put, as its own scaling doesn't count. One that never settles counts as landed after a while.
function useHasAnchorLanded(anchorSelector: string): boolean {
  const [landedSelector, setLandedSelector] = useState<string | null>(null)
  useEffect(() => {
    let frame = 0
    let boxBefore: Box | null = null
    let framesStill = 0
    const timer = setTimeout(() => land(), LONGEST_WAIT_TO_LAND_MS)
    function land() {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      setLandedSelector(anchorSelector)
    }
    const watchAnchor = () => {
      const anchor = document.querySelector(anchorSelector)
      const box = anchor ? measureWithoutOwnScale(anchor) : null
      framesStill = isSameBox(boxBefore, box) ? framesStill + 1 : 0
      boxBefore = box
      if (framesStill >= FRAMES_STILL_TO_LAND) land()
      else frame = requestAnimationFrame(watchAnchor)
    }
    frame = requestAnimationFrame(watchAnchor)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [anchorSelector])
  return landedSelector === anchorSelector
}

// Only animations that end count, or an endless one would keep a card following forever.
function isAnythingAnimating(): boolean {
  return document.getAnimations().some((animation) => {
    const isEndless = animation.effect?.getComputedTiming().endTime === Infinity
    return animation.playState === 'running' && !isEndless
  })
}

// Beside the anchor on the side the card is already on while that side has room, else on the right if it fits, else on
// the left, else below it; always inside the window and, on the page, clear of the comments panel. The large view lies
// over the panel, so a card there has the whole window.
function positionBeside(card: HTMLElement, anchor: Element | null, keptSide: CardSide | null): CardPlacement {
  const width = card.offsetWidth
  const height = card.offsetHeight
  const isOverLargeView = card.closest('.large-view') !== null
  const panel = isOverLargeView ? null : document.querySelector('.comments-panel')
  const rightEdge = panel ? panel.getBoundingClientRect().left : window.innerWidth
  const rightLimit = rightEdge - WINDOW_MARGIN - width
  const bottomLimit = window.innerHeight - WINDOW_MARGIN - height
  if (!anchor) {
    const top = Math.max(WINDOW_MARGIN, bottomLimit / 2)
    return { left: Math.round(rightLimit / 2), top: Math.round(top), side: 'below' }
  }

  const box = measureWithoutOwnScale(anchor)
  const leftWhenOnRight = box.right + CARD_GAP
  const leftWhenOnLeft = box.left - CARD_GAP - width
  const side = pickSide(keptSide, leftWhenOnRight <= rightLimit, leftWhenOnLeft >= WINDOW_MARGIN)
  const leftOnSide = { right: leftWhenOnRight, left: leftWhenOnLeft, below: clamp(box.left, WINDOW_MARGIN, rightLimit) }
  const topWanted = side === 'below' ? box.bottom + CARD_GAP : box.top - CARD_GAP
  return { left: Math.round(leftOnSide[side]), top: Math.round(clamp(topWanted, WINDOW_MARGIN, bottomLimit)), side }
}

// The side the card is on wins while it has room, so a pin at the edge of the room can't flip the card back and forth.
function pickSide(keptSide: CardSide | null, fitsOnRight: boolean, fitsOnLeft: boolean): CardSide {
  if (keptSide === 'left' && fitsOnLeft) return 'left'
  if (fitsOnRight) return 'right'
  return fitsOnLeft ? 'left' : 'below'
}

// A pin's box without its own scaling, so a pin that pulses or grows on hover doesn't move its card.
function measureWithoutOwnScale(anchor: Element): Box {
  const box = anchor.getBoundingClientRect()
  const ownScale = Number.parseFloat(getComputedStyle(anchor).scale) || 1
  const centerX = box.left + box.width / 2
  const centerY = box.top + box.height / 2
  const halfWidth = box.width / ownScale / 2
  const halfHeight = box.height / ownScale / 2
  const [left, right] = [centerX - halfWidth, centerX + halfWidth]
  const [top, bottom] = [centerY - halfHeight, centerY + halfHeight]
  return { left, right, top, bottom }
}

function isSameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5
}

function isSamePosition(a: CardPosition | null, b: CardPosition): boolean {
  return a !== null && a.left === b.left && a.top === b.top
}

// A click on a pin opens that pin's card instead, a click in the comments panel or on the Comments button leaves it
// open, and Esc in a text box is the text box's own. A click on a picture only closes the card, so closing a card
// never opens a picture large as well; the next click does.
function useDismissal(cardRef: RefObject<HTMLElement | null>, onDismiss: (() => void) | undefined): void {
  const latestOnDismiss = useRef(onDismiss)
  latestOnDismiss.current = onDismiss
  useEffect(() => {
    const answerPointerDown = (event: PointerEvent) => {
      const target = event.target as Element
      const isInsideCard = cardRef.current?.contains(target) ?? false
      const isOnPin = target.closest('.comment-pin') !== null
      const isOnCommentsControls = target.closest('[data-keeps-comment-open]') !== null
      const dismiss = latestOnDismiss.current
      if (isInsideCard || isOnPin || isOnCommentsControls || !dismiss) return
      const wouldOpenPicture = isPlainLeftClick(event) && target.closest('a.picture') !== null
      if (wouldOpenPicture) swallowClickEndingThisPress()
      dismiss()
    }
    const answerKey = (event: KeyboardEvent) => {
      const isEscape = event.key === 'Escape' && !event.defaultPrevented
      if (isEscape && !isTypingIn(event.target)) latestOnDismiss.current?.()
    }
    document.addEventListener('pointerdown', answerPointerDown)
    document.addEventListener('keydown', answerKey)
    return () => {
      document.removeEventListener('pointerdown', answerPointerDown)
      document.removeEventListener('keydown', answerKey)
    }
  }, [cardRef])
}

// The click that ends this press does nothing. A press that ends in a drag brings no click, so once the press is over
// the next click is left alone.
function swallowClickEndingThisPress(): void {
  const swallowClick = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const stopSwallowingSoon = () => setTimeout(() => document.removeEventListener('click', swallowClick, true))
  document.addEventListener('click', swallowClick, { capture: true, once: true })
  document.addEventListener('pointerup', stopSwallowingSoon, { capture: true, once: true })
  document.addEventListener('pointercancel', stopSwallowingSoon, { capture: true, once: true })
}

/** True when a key went to a text field, where it's typing rather than a shortcut. */
export function isTypingIn(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element?.closest?.('input, textarea, select, [contenteditable="true"]') != null
}

/** Runs a change and keeps the reason it failed, if it did, to show beside it. */
export function useAction(): [string | null, (action: () => Promise<void>) => void] {
  const [problem, setProblem] = useState<string | null>(null)
  const runAction = useCallback((action: () => Promise<void>) => {
    setProblem(null)
    action().catch((error) => setProblem(error instanceof Error ? error.message : 'That didn’t work.'))
  }, [])
  return [problem, runAction]
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function CommentIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7.5L4.5 14v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function ReopenIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M1.5 4v6h6 M3.6 15a9 9 0 1 0 2.1-9.4L1.5 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function DotsIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="2.5" cy="6" r="1.3" fill="currentColor" />
      <circle cx="6" cy="6" r="1.3" fill="currentColor" />
      <circle cx="9.5" cy="6" r="1.3" fill="currentColor" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M10.6 2.9l2.5 2.5-7.4 7.4-3.2.7.7-3.2z M9.1 4.4l2.5 2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.8 4.6h10.4 M6.2 4.6V3h3.6v1.6 M4.3 4.6l.7 8.6h6l.7-8.6 M6.8 7v4 M9.2 7v4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PaperPlaneIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M14.2 1.8L1.8 7l5 1.9 1.9 5z M14.2 1.8L6.8 8.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
