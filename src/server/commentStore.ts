import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, realpath, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  cantMoveError,
  checkMessageText,
  CommentError,
  createComment,
  isCommentId,
  isCopyFileName,
  isOnOrInside,
  movedTarget,
  parseCommentSpot,
  parseCommentTarget,
  parseCommentToken,
  parseStoredComment,
  randomId,
  withAnswerFromAgent,
  withDone,
  withMessageFromYou,
  withMessageFromYouEdited,
  withoutMessageFromYou,
} from './comments.ts'
import type { CommentSpot, CommentTarget, StoredComment } from './comments.ts'
import type { ImageSize } from './imageSize.ts'
import { isInsideFolder } from './readFolder.ts'

// Where comments are kept: one JSON file per comment in the app's `.screenwall/comments/` folder, beside the copies of
// the pictures they're on. Every change reads the comment fresh, applies one of the rules in comments.ts, and replaces
// the whole file at once, so the page and an agent writing at the same moment can't leave half a file. A deleted
// comment's file waits a minute in `deleted/`, so Undo can bring it back.

/** Every comment in a project, and the names of comment files that couldn't be read. */
export type CommentsOnDisk = { comments: StoredComment[]; unreadableFiles: string[] }

/** A new comment from the page, with the picture to keep a copy of when it's on a picture. */
export type NewComment = {
  target: CommentTarget
  spot: CommentSpot | null
  sizeThen: ImageSize | null
  pictureFile: string | null
  text: string
}

/** Reads and writes one app's comments. Every change reads the comment fresh and replaces its whole file. */
export type CommentStore = {
  commentsFolder: string
  readComments(): Promise<CommentsOnDisk>
  startComment(newComment: NewComment): Promise<StoredComment>
  addMessageFromYou(id: string, text: string): Promise<StoredComment>
  editMessageFromYou(id: string, messageId: string, text: string): Promise<StoredComment>
  /** Deletes the whole comment when it was its only message, and then resolves with null. */
  deleteMessageFromYou(id: string, messageId: string): Promise<StoredComment | null>
  setDone(id: string, isDone: boolean): Promise<StoredComment>
  /** Deletes a whole comment, replies and all, whatever the agent answered. */
  deleteComment(id: string): Promise<void>
  /** Brings back a comment deleted in the last minute, as it was, with its copy. */
  restoreComment(id: string): Promise<StoredComment>
  /** Removes comments deleted over a minute ago for good, and the copies no comment uses. */
  removeOldDeletedComments(): Promise<void>
  clearDoneComments(): Promise<number>
  recordAgentRead(comments: StoredComment[]): Promise<void>
  answerAsAgent(token: string, text: string, isReadyForReview: boolean): Promise<StoredComment>
  moveComments(fromParts: string[], toParts: string[]): Promise<StoredComment[]>
  copyFilePath(copyName: string): string
  resolveCopyFile(copyName: string): Promise<string | null>
}

export const APP_FOLDER_NAME = '.screenwall'
const COMMENTS_FOLDER_NAME = 'comments'
const COPIES_FOLDER_NAME = 'pictures'
const DELETED_FOLDER_NAME = 'deleted'
/** How long a deleted comment can be brought back. */
export const KEEP_DELETED_MS = 60_000
const GITIGNORE_TEXT = '# Screenwall keeps comments for agents here. Delete this file to keep them in git.\n*\n'
// Clear leaves copies made or reused in the last minute, which a comment being written right then may need.
const RECENT_COPY_MS = 60_000

export function createCommentStore(appFolder: string): CommentStore {
  const screenwallFolder = path.join(appFolder, APP_FOLDER_NAME)
  const commentsFolder = path.join(screenwallFolder, COMMENTS_FOLDER_NAME)
  const copiesFolder = path.join(commentsFolder, COPIES_FOLDER_NAME)
  const deletedFolder = path.join(commentsFolder, DELETED_FOLDER_NAME)

  return {
    commentsFolder,
    readComments,

    async startComment(newComment) {
      const target = parseCommentTarget(newComment.target)
      const isOnPicture = target.picture !== null
      const spot = isOnPicture ? parseCommentSpot(newComment.spot) : null
      const text = checkMessageText(newComment.text)
      await makeCommentsFolder()
      const copyName = isOnPicture && newComment.pictureFile ? await keepCopyOfPicture(newComment.pictureFile) : null
      const sizeThen = isOnPicture ? newComment.sizeThen : null
      const comment = createComment({ id: await pickUnusedId(), target, spot, sizeThen, copyName, text })
      await writeComment(comment)
      return comment
    },

    async addMessageFromYou(id, text) {
      const checkedText = checkMessageText(text)
      return updateComment(id, (comment) => withMessageFromYou(comment, checkedText))
    },

    async editMessageFromYou(id, messageId, text) {
      const checkedText = checkMessageText(text)
      return updateComment(id, (comment) => withMessageFromYouEdited(comment, messageId, checkedText))
    },

    async deleteMessageFromYou(id, messageId) {
      const whatsLeft = await updateOrDeleteComment(id, (comment) => withoutMessageFromYou(comment, messageId))
      if (whatsLeft === null) await removeOldDeletedComments()
      return whatsLeft
    },

    async setDone(id, isDone) {
      return updateComment(id, (comment) => withDone(comment, isDone))
    },

    async deleteComment(id) {
      await updateOrDeleteComment(id, () => null)
      await removeOldDeletedComments()
    },

    async restoreComment(id) {
      const comment = isCommentId(id) ? await readCommentFile(deletedFolder, `${id}.json`) : null
      if (!comment) throw new CommentError('not-found', `Comment ${id} can’t be brought back any more.`)
      const isIdTaken = await stat(commentFilePath(id)).then(() => true, () => false)
      if (isIdTaken) throw new CommentError('refused', `There’s a comment ${id} already.`)
      await rename(deletedFilePath(id), commentFilePath(id))
      return comment
    },

    removeOldDeletedComments,

    async clearDoneComments() {
      const { comments } = await readComments()
      const doneComments = comments.filter((comment) => comment.isDone)
      const deleteIfStillDone = (comment: StoredComment) => (comment.isDone ? null : comment)
      let clearedCount = 0
      for (const doneComment of doneComments) {
        const whatsLeft = await updateOrDeleteComment(doneComment.id, deleteIfStillDone).catch(ignoreMissingComment)
        if (whatsLeft === null) clearedCount++
      }
      await removeOldDeletedComments()
      return clearedCount
    },

    // Records the revision the agent was shown, so a change made while it was listing stays unread. Reading isn't a
    // change, so the revision stays as it is.
    async recordAgentRead(comments) {
      const now = Date.now()
      for (const shownComment of comments) {
        const agentRead = { at: now, revision: shownComment.revision }
        await updateComment(shownComment.id, (comment) => ({ ...comment, agentRead })).catch(ignoreMissingComment)
      }
    },

    async answerAsAgent(token, text, isReadyForReview) {
      const parsedToken = parseCommentToken(token)
      if (!parsedToken) {
        const howToGiveIt = 'Give it as the list printed it, like k3x9m2@3.'
        throw new CommentError('refused', `“${token}” isn’t a comment id. ${howToGiveIt}`)
      }
      const checkedText = checkMessageText(text)
      const answer = (comment: StoredComment) =>
        withAnswerFromAgent(comment, parsedToken.revision, checkedText, isReadyForReview)
      return updateComment(parsedToken.id, answer)
    },

    // Moving changes where a comment is, not what was said, so it doesn't count as a change an agent's answer could
    // miss. Nothing moves unless every comment can.
    async moveComments(fromParts, toParts) {
      const { comments } = await readComments()
      const commentsToMove = comments.filter((comment) => isOnOrInside(comment.target, fromParts))
      const commentThatCantMove = commentsToMove.find((comment) => !movedTarget(comment.target, fromParts, toParts))
      if (commentThatCantMove) throw cantMoveError(commentThatCantMove.target, toParts)

      const moveComment = (comment: StoredComment) => {
        const target = movedTarget(comment.target, fromParts, toParts)
        return target ? { ...comment, target } : comment
      }
      const movedComments: StoredComment[] = []
      for (const commentToMove of commentsToMove) {
        const moved = await updateComment(commentToMove.id, moveComment).catch(ignoreMissingComment)
        if (moved) movedComments.push(moved)
      }
      return movedComments
    },

    copyFilePath(copyName) {
      return path.join(copiesFolder, copyName)
    },

    async resolveCopyFile(copyName) {
      if (!isCopyFileName(copyName)) return null
      try {
        const realCopiesFolder = await realpath(copiesFolder)
        const realCopy = await realpath(path.join(copiesFolder, copyName))
        const isInside = isInsideFolder(realCopy, realCopiesFolder)
        return isInside && (await stat(realCopy)).isFile() ? realCopy : null
      } catch {
        return null
      }
    },
  }

  function readComments(): Promise<CommentsOnDisk> {
    return readCommentsIn(commentsFolder)
  }

  async function readCommentsIn(folder: string): Promise<CommentsOnDisk> {
    const fileNames = await readdir(folder).catch((): string[] => [])
    const commentFileNames = fileNames.filter((name) => name.endsWith('.json') && !name.startsWith('.'))
    const readings = await Promise.all(commentFileNames.map((fileName) => readCommentFile(folder, fileName)))
    const comments = readings.filter((comment) => comment !== null)
    const unreadableFiles = commentFileNames.filter((_name, index) => readings[index] === null)
    return { comments, unreadableFiles }
  }

  async function readCommentFile(folder: string, fileName: string): Promise<StoredComment | null> {
    const text = await readFile(path.join(folder, fileName), 'utf8').catch(() => null)
    if (text === null) return null
    return parseStoredComment(text, fileName.slice(0, -'.json'.length))
  }

  function updateComment(id: string, change: (comment: StoredComment) => StoredComment): Promise<StoredComment> {
    return updateOrDeleteComment(id, change) as Promise<StoredComment>
  }

  // Reads the comment fresh, applies the change and replaces the whole file at once. A change that returns null
  // deletes the comment; one that returns the comment untouched writes nothing.
  async function updateOrDeleteComment(
    id: string,
    change: (comment: StoredComment) => StoredComment | null,
  ): Promise<StoredComment | null> {
    const comment = isCommentId(id) ? await readCommentFile(commentsFolder, `${id}.json`) : null
    if (!comment) throw new CommentError('not-found', `There’s no comment ${id}. It may have been deleted.`)
    const changed = change(comment)
    if (changed === null) await moveCommentToDeleted(id)
    else if (changed !== comment) await writeComment(changed)
    return changed
  }

  // Its file's time becomes the time it was deleted, which says when it goes for good.
  async function moveCommentToDeleted(id: string): Promise<void> {
    await mkdir(deletedFolder, { recursive: true })
    const isMoved = await rename(commentFilePath(id), deletedFilePath(id)).then(() => true, ignoreMissingFile)
    if (!isMoved) return
    const now = new Date()
    await utimes(deletedFilePath(id), now, now)
  }

  async function removeOldDeletedComments(): Promise<void> {
    const fileNames = await readdir(deletedFolder).catch((): string[] => [])
    for (const fileName of fileNames) {
      const filePath = path.join(deletedFolder, fileName)
      const deletedAt = (await stat(filePath).catch(() => null))?.mtimeMs ?? 0
      const isOld = Date.now() - deletedAt >= KEEP_DELETED_MS
      if (isOld) await rm(filePath, { force: true })
    }
    await removeCopiesNoCommentUses()
  }

  async function writeComment(comment: StoredComment): Promise<void> {
    const temporaryPath = path.join(commentsFolder, `.${comment.id}.${randomSuffix()}.tmp`)
    await writeFile(temporaryPath, `${JSON.stringify(comment, null, 2)}\n`)
    await rename(temporaryPath, commentFilePath(comment.id))
  }

  function commentFilePath(id: string): string {
    return path.join(commentsFolder, `${id}.json`)
  }

  function deletedFilePath(id: string): string {
    return path.join(deletedFolder, `${id}.json`)
  }

  // Making `.screenwall` is the one time Screenwall writes its .gitignore, so an app that deletes it to keep its
  // comments in git doesn't get it back.
  async function makeCommentsFolder(): Promise<void> {
    const madeScreenwallFolder = await mkdir(screenwallFolder).then(() => true, ignoreFolderExists)
    if (madeScreenwallFolder) await writeFile(path.join(screenwallFolder, '.gitignore'), GITIGNORE_TEXT)
    await mkdir(copiesFolder, { recursive: true })
  }

  // Copies are named after their content, so comments on the same version of a picture share one. Reusing a copy
  // marks it as fresh, so a Clear running at that moment leaves it.
  async function keepCopyOfPicture(pictureFile: string): Promise<string> {
    const bytes = await readFile(pictureFile)
    const contentHash = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    const copyName = `${contentHash}${path.extname(pictureFile).toLowerCase()}`
    const copyPath = path.join(copiesFolder, copyName)
    const isAlreadyKept = await stat(copyPath).then(() => true, () => false)
    if (isAlreadyKept) {
      const now = new Date()
      await utimes(copyPath, now, now)
      return copyName
    }
    const temporaryPath = path.join(copiesFolder, `.${copyName}.${randomSuffix()}.tmp`)
    await writeFile(temporaryPath, bytes)
    await rename(temporaryPath, copyPath)
    return copyName
  }

  async function pickUnusedId(): Promise<string> {
    for (;;) {
      const id = randomId()
      const isTaken = await stat(commentFilePath(id)).then(() => true, () => false)
      if (!isTaken) return id
    }
  }

  // An unreadable comment file might use any copy, so nothing is removed while there is one. A deleted comment keeps
  // its copy while it can still be brought back.
  async function removeCopiesNoCommentUses(): Promise<void> {
    const current = await readComments()
    const deleted = await readCommentsIn(deletedFolder)
    const hasUnreadableFile = current.unreadableFiles.length > 0 || deleted.unreadableFiles.length > 0
    if (hasUnreadableFile) return
    const usedCopies = new Set([...current.comments, ...deleted.comments].map((comment) => comment.copyName))
    const copyNames = await readdir(copiesFolder).catch((): string[] => [])
    const unusedCopies = copyNames.filter((name) => isCopyFileName(name) && !usedCopies.has(name))
    for (const copyName of unusedCopies) {
      const copyPath = path.join(copiesFolder, copyName)
      const modified = (await stat(copyPath).catch(() => null))?.mtimeMs ?? 0
      const isRecent = Date.now() - modified < RECENT_COPY_MS
      if (!isRecent) await rm(copyPath, { force: true })
    }
  }
}

function randomSuffix(): string {
  return randomBytes(4).toString('hex')
}

function ignoreFolderExists(error: NodeJS.ErrnoException): false {
  if (error.code === 'EEXIST') return false
  throw error
}

function ignoreMissingFile(error: NodeJS.ErrnoException): false {
  if (error.code === 'ENOENT') return false
  throw error
}

function ignoreMissingComment(error: unknown): null {
  if (error instanceof CommentError && error.reason === 'not-found') return null
  throw error
}
