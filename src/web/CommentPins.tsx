import type { CSSProperties } from 'react'
import type { CommentSpot, ShownComment } from './api.ts'
import { useCommentsOnScreen } from './commentsOnScreen.ts'
import type { OpenCommentCount } from './commentsOnWall.ts'
import { CheckIcon, CommentIcon, DotsIcon } from './icons.tsx'
import { countOf } from './words.ts'

// Comments on the wall: the pins at their spots on pictures and beside names, which open their comment's card, the
// Comment button that starts one, and the count of the open ones.

/** How a comment stands, as its pin's tooltip and its card say it. */
export const STATUS_WORDS: Record<ShownComment['status'], string> = {
  'waiting-on-agent': 'Waiting on the agent',
  question: 'Your turn: the agent answered',
  'ready-for-review': 'Your turn: ready for review',
  done: 'Resolved',
}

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
  const yourTurnNote = isAnyYourTurn ? ', your turn' : ''
  const className = isAnyYourTurn ? 'comment-count your-turn' : 'comment-count'
  return (
    <span className={className} title={`${countOf(count, 'comment')} not resolved${yourTurnNote}`}>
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

export function pinLookOf(comment: ShownComment): string {
  if (comment.status === 'done') return 'done'
  return comment.status === 'waiting-on-agent' ? 'waiting' : 'your-turn'
}

/** Where a pin sits on its picture: across in shares of the width, down in widths of the picture (see the styles). */
function pinPositionStyle(spot: CommentSpot): CSSProperties {
  return { '--across': spot.across, '--down': spot.down } as CSSProperties
}

function describePin(comment: ShownComment): string {
  const firstLine = comment.messages[0].text.split('\n')[0]
  return `${STATUS_WORDS[comment.status]}: ${firstLine}`
}
