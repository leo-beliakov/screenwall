import { useCommentsToggle } from './CommentsPanel.tsx'
import { useCopyButton } from './copyText.ts'
import { CheckIcon, CommentIcon } from './icons.tsx'

// The dock under a picture open large: the arrows that step through the page, with where the picture is between them,
// then Comment, the eye that shows and hides comments, and Copy path. While a new comment's spot is being chosen, it
// says what to do instead and offers Cancel. Its tooltips show sooner than the browser's own and name the keys.

/** What the dock needs from the comment being written on the picture. */
export type CommentBeingWritten = { isPlacingPin: boolean; isWriting: boolean; start(): void; cancel(): void }

type DockProps = {
  /** Where the picture is in the page's reading order, counted from 1. */
  position: number
  total: number
  /** Null at either end of the page. */
  stepToPrevious: (() => void) | null
  stepToNext: (() => void) | null
  newComment: CommentBeingWritten
  /** The picture's path, as Copy path copies it. */
  path: string
}

export function LargeViewDock(props: DockProps) {
  const { newComment } = props
  return (
    <nav className="large-dock large-chrome" aria-label="Picture">
      {newComment.isPlacingPin ? <PlacingHint onCancel={newComment.cancel} /> : <DockButtons {...props} />}
    </nav>
  )
}

// With comments hidden there's no Comment button, just the eye that shows them. While a comment is being written,
// Comment is dimmed rather than gone, so nothing beside it moves.
function DockButtons(props: DockProps) {
  const { position, total, stepToPrevious, stepToNext, newComment, path } = props
  const { commentsHidden, toggleComments } = useCommentsToggle()
  return (
    <>
      <button
        type="button"
        className="large-icon-button large-tip"
        data-tip="Previous · ←"
        aria-label="Previous picture"
        disabled={!stepToPrevious}
        onClick={stepToPrevious ?? undefined}
      >
        <ChevronIcon direction="left" />
      </button>
      <span className="large-dock-count">
        {position} of {total}
      </span>
      <button
        type="button"
        className="large-icon-button large-tip"
        data-tip="Next · →"
        aria-label="Next picture"
        disabled={!stepToNext}
        onClick={stepToNext ?? undefined}
      >
        <ChevronIcon direction="right" />
      </button>
      <span className="large-dock-divider" aria-hidden="true" />
      {!commentsHidden && (
        <button
          type="button"
          className="large-dock-comment large-tip"
          data-tip="Comment · C"
          disabled={newComment.isWriting}
          onClick={newComment.start}
        >
          <CommentIcon />
          Comment
        </button>
      )}
      <button
        type="button"
        className="large-icon-button large-tip"
        data-tip={commentsHidden ? 'Show comments' : 'Hide comments'}
        aria-label="Show comments"
        aria-pressed={!commentsHidden}
        onClick={toggleComments}
      >
        {commentsHidden ? <EyeOffIcon /> : <EyeIcon />}
      </button>
      <CopyPathButton path={path} />
    </>
  )
}

// Pointing at it shows the path it copies. Once copied, "Copied" shows where that tooltip was, so nothing beside it
// moves.
function CopyPathButton({ path }: { path: string }) {
  const [copied, copy] = useCopyButton()
  return (
    <button
      type="button"
      className={copied ? 'large-icon-button large-copy' : 'large-icon-button large-copy large-tip'}
      data-tip={`Copy path\n${path}`}
      data-tip-align="end"
      aria-label={copied ? 'Copied' : 'Copy path'}
      onClick={() => copy(path)}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      {copied && <span className="large-copied">Copied</span>}
    </button>
  )
}

function PlacingHint({ onCancel }: { onCancel: () => void }) {
  return (
    <>
      <p className="large-hint">Click the spot the comment is about</p>
      <button type="button" className="large-button" title="Cancel (Esc)" onClick={onCancel}>
        Cancel
      </button>
    </>
  )
}

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  const path = direction === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CopyIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6.5 5.5h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function EyeIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M9.9 5.2A9.6 9.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.8 3.7 M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.4 9.4 0 0 0 5.4-1.6 M9.9 9.9a3 3 0 0 0 4.2 4.2 M3 3l18 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
