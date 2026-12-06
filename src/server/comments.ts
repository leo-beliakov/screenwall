import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, realpath, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ImageSize } from './imageSize.ts'
import { makeSlugsUnique } from './names.ts'
import { isInsideFolder } from './readFolder.ts'
import type { Group, Page, Picture } from './readFolder.ts'

// Comments for agents: one JSON file per comment in the app's `.screenwall/comments/` folder. Both the server and the
// `screenwall comments` command read and write them through this file, so the rules live here. The design is in
// docs/spec.md, under Comments.

/** What a comment is on, by the parts of its address: a page, a group on it, or a picture in a group or loose. */
export type CommentTarget = { page: string; group: string | null; picture: string | null }

export type TargetKind = 'picture' | 'group' | 'page'

/** A spot on a picture from its top left corner, in shares of the picture's width both across and down. */
export type CommentSpot = { across: number; down: number }

/** One message: yours, or an agent's answer, which may mark the comment ready for review. */
export type CommentMessage = {
  id: string
  from: 'you' | 'agent'
  text: string
  at: number
  editedAt: number | null
  isReadyForReview: boolean
}

/** A comment as it's kept on disk. */
export type StoredComment = {
  id: string
  target: CommentTarget
  spot: CommentSpot | null
  /** The picture's size when the comment was written, so the spot can be told in pixels of the copy. */
  sizeThen: ImageSize | null
  /** The copy of the picture as it was then, by its file name in the comments' `pictures` folder. */
  copyName: string | null
  messages: CommentMessage[]
  isDone: boolean
  /** Counts changes to what was said or decided, so an agent's answer to an older version can be refused. */
  revision: number
  createdAt: number
  /** When an agent last listed the comment, and which revision it was shown. */
  agentRead: AgentRead | null
}

export type AgentRead = { at: number; revision: number }

/** Whose turn it is: the agent's, or yours, with a question or a fix to review. A done comment is nobody's. */
export type CommentStatus = 'waiting-on-agent' | 'question' | 'ready-for-review' | 'done'

/** A comment as the page shows it: whose turn it is, whether its target is still there, what you can still change. */
export type ShownComment = StoredComment & {
  status: CommentStatus
  isReadByAgent: boolean
  isFound: boolean
  changeableMessageIds: string[]
}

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

/** Where a comment's picture, group or page is on the wall now. */
export type FoundTarget = { page: Page; group: Group | null; picture: Picture | null }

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
  /** Deletes a whole comment, replies and all, whatever the agent answered, and the copy no other comment uses. */
  deleteComment(id: string): Promise<void>
  clearDoneComments(): Promise<number>
  recordAgentRead(comments: StoredComment[]): Promise<void>
  answerAsAgent(token: string, text: string, isReadyForReview: boolean): Promise<StoredComment>
  moveComments(fromParts: string[], toParts: string[]): Promise<StoredComment[]>
  copyFilePath(copyName: string): string
  resolveCopyFile(copyName: string): Promise<string | null>
}

type CommentErrorReason = 'not-found' | 'refused' | 'stale'

/** A change the comment rules refuse, with a message to show as it is and, when there is one, the comment as it is. */
export class CommentError extends Error {
  reason: CommentErrorReason
  comment: StoredComment | null

  constructor(reason: CommentErrorReason, message: string, comment: StoredComment | null = null) {
    super(message)
    this.reason = reason
    this.comment = comment
  }
}

export const APP_FOLDER_NAME = '.screenwall'
const COMMENTS_FOLDER_NAME = 'comments'
const COPIES_FOLDER_NAME = 'pictures'
const GITIGNORE_TEXT = '# Screenwall keeps comments for agents here. Delete this file to keep them in git.\n*\n'
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ID_LENGTH = 6
const ID_PATTERN = /^[a-z0-9]{6}$/
const TOKEN_PATTERN = /^([a-z0-9]{6})@(\d+)$/
const COPY_NAME_PATTERN = /^[0-9a-f]{16}\.(png|jpg|jpeg|webp|gif)$/
const MESSAGE_LENGTH_LIMIT = 20_000
const ADDRESS_PART_LENGTH_LIMIT = 500
// Clear leaves copies made or reused in the last minute, which a comment being written right then may need.
const RECENT_COPY_MS = 60_000
const COMMENTS_PAGE_SLUG = 'comments'

export function createCommentStore(appFolder: string): CommentStore {
  const screenwallFolder = path.join(appFolder, APP_FOLDER_NAME)
  const commentsFolder = path.join(screenwallFolder, COMMENTS_FOLDER_NAME)
  const copiesFolder = path.join(commentsFolder, COPIES_FOLDER_NAME)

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
      const firstMessage = createMessage('you', text, false)
      const comment: StoredComment = {
        id: await pickUnusedId(),
        target,
        spot,
        sizeThen: isOnPicture ? newComment.sizeThen : null,
        copyName,
        messages: [firstMessage],
        isDone: false,
        revision: 1,
        createdAt: firstMessage.at,
        agentRead: null,
      }
      await writeComment(comment)
      return comment
    },

    async addMessageFromYou(id, text) {
      const checkedText = checkMessageText(text)
      return updateComment(id, (comment) => {
        const message = createMessage('you', checkedText, false)
        return changed({ ...comment, messages: [...comment.messages, message], isDone: false })
      })
    },

    async editMessageFromYou(id, messageId, text) {
      const checkedText = checkMessageText(text)
      return updateComment(id, (comment) => {
        checkYouCanChangeMessage(comment, messageId)
        const editMessage = (message: CommentMessage) =>
          message.id === messageId ? { ...message, text: checkedText, editedAt: Date.now() } : message
        return changed({ ...comment, messages: comment.messages.map(editMessage) })
      })
    },

    async deleteMessageFromYou(id, messageId) {
      return updateOrDeleteComment(id, (comment) => {
        checkYouCanChangeMessage(comment, messageId)
        const messagesLeft = comment.messages.filter((message) => message.id !== messageId)
        return messagesLeft.length === 0 ? null : changed({ ...comment, messages: messagesLeft })
      })
    },

    async setDone(id, isDone) {
      return updateComment(id, (comment) => {
        const isAlreadySo = comment.isDone === isDone
        return isAlreadySo ? comment : changed({ ...comment, isDone })
      })
    },

    async deleteComment(id) {
      await updateOrDeleteComment(id, () => null)
      await removeCopiesNoCommentUses()
    },

    async clearDoneComments() {
      const { comments } = await readComments()
      const doneComments = comments.filter((comment) => comment.isDone)
      const deleteIfStillDone = (comment: StoredComment) => (comment.isDone ? null : comment)
      let clearedCount = 0
      for (const doneComment of doneComments) {
        const whatsLeft = await updateOrDeleteComment(doneComment.id, deleteIfStillDone).catch(ignoreMissingComment)
        if (whatsLeft === null) clearedCount++
      }
      await removeCopiesNoCommentUses()
      return clearedCount
    },

    // Records the revision the agent was shown, so a change made while it was listing stays unread.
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
      return updateComment(parsedToken.id, (comment) => {
        checkAgentCanAnswer(comment, parsedToken.revision)
        const answer = createMessage('agent', checkedText, isReadyForReview)
        return changed({ ...comment, messages: [...comment.messages, answer] })
      })
    },

    // Moving changes where a comment is, not what was said, so it doesn't count as a change an agent's answer could
    // miss. Nothing moves unless every comment can.
    async moveComments(fromParts, toParts) {
      const { comments } = await readComments()
      const commentsToMove = comments.filter((comment) => startsWithParts(partsOfTarget(comment.target), fromParts))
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

  async function readComments(): Promise<CommentsOnDisk> {
    const fileNames = await readdir(commentsFolder).catch((): string[] => [])
    const commentFileNames = fileNames.filter((name) => name.endsWith('.json') && !name.startsWith('.'))
    const readings = await Promise.all(commentFileNames.map(readCommentFile))
    const comments = readings.filter((comment) => comment !== null)
    const unreadableFiles = commentFileNames.filter((_name, index) => readings[index] === null)
    return { comments, unreadableFiles }
  }

  async function readCommentFile(fileName: string): Promise<StoredComment | null> {
    const text = await readFile(path.join(commentsFolder, fileName), 'utf8').catch(() => null)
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
    const comment = ID_PATTERN.test(id) ? await readCommentFile(`${id}.json`) : null
    if (!comment) throw new CommentError('not-found', `There’s no comment ${id}. It may have been deleted.`)
    const changed = change(comment)
    if (changed === null) await rm(commentFilePath(id), { force: true })
    else if (changed !== comment) await writeComment(changed)
    return changed
  }

  async function writeComment(comment: StoredComment): Promise<void> {
    const temporaryPath = path.join(commentsFolder, `.${comment.id}.${randomSuffix()}.tmp`)
    await writeFile(temporaryPath, `${JSON.stringify(comment, null, 2)}\n`)
    await rename(temporaryPath, commentFilePath(comment.id))
  }

  function commentFilePath(id: string): string {
    return path.join(commentsFolder, `${id}.json`)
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

  // An unreadable comment file might use any copy, so nothing is removed while there is one.
  async function removeCopiesNoCommentUses(): Promise<void> {
    const { comments, unreadableFiles } = await readComments()
    if (unreadableFiles.length > 0) return
    const usedCopies = new Set(comments.map((comment) => comment.copyName))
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

/** Whose turn a comment is: whoever didn't write last, unless it's done. */
export function commentStatusOf(comment: StoredComment): CommentStatus {
  if (comment.isDone) return 'done'
  const lastMessage = comment.messages[comment.messages.length - 1]
  if (lastMessage.from === 'you') return 'waiting-on-agent'
  return lastMessage.isReadyForReview ? 'ready-for-review' : 'question'
}

/** True once an agent has listed the comment as it is now. */
export function isReadByAgent(comment: StoredComment): boolean {
  return comment.agentRead?.revision === comment.revision
}

/** Your messages the agent hasn't answered yet: the ones after its last answer. */
export function changeableMessageIdsOf(comment: StoredComment): string[] {
  const lastAnswerIndex = comment.messages.findLastIndex((message) => message.from === 'agent')
  const unansweredMessages = comment.messages.slice(lastAnswerIndex + 1)
  return unansweredMessages.filter((message) => message.from === 'you').map((message) => message.id)
}

/** Comments as the page shows them, in the order of what they're on along the wall. */
export function prepareCommentsForPage(comments: StoredComment[], pages: Page[]): ShownComment[] {
  const shownComments = comments.map((comment) => ({
    ...comment,
    status: commentStatusOf(comment),
    isReadByAgent: isReadByAgent(comment),
    isFound: findTargetInPages(comment.target, pages) !== null,
    changeableMessageIds: changeableMessageIdsOf(comment),
  }))
  return sortCommentsInWallOrder(shownComments, pages)
}

/** Where a comment's picture, group or page is now, by exact address parts, or null if it's gone. */
export function findTargetInPages(target: CommentTarget, pages: Page[]): FoundTarget | null {
  const page = pages.find((candidate) => candidate.slug === target.page)
  if (!page) return null
  const group = target.group === null ? null : page.groups.find((candidate) => candidate.slug === target.group)
  if (group === undefined) return null
  if (target.picture === null) return { page, group, picture: null }
  const picturesThere = group ? group.pictures : page.loosePictures
  const picture = picturesThere.find((candidate) => candidate.slug === target.picture)
  return picture ? { page, group, picture } : null
}

/** Sorts comments by where what they're on shows: page, group, picture, spot. Ones not found go last. */
export function sortCommentsInWallOrder<T extends StoredComment>(comments: T[], pages: Page[]): T[] {
  const positions = new Map(comments.map((comment) => [comment.id, wallPositionOf(comment, pages)]))
  const compare = (a: T, b: T) => compareWallPositions(positions.get(a.id) ?? [], positions.get(b.id) ?? [])
  return [...comments].sort(compare)
}

/** The Comments page's address part: "comments", unless a page already has it. */
export function commentsPageSlugFor(pages: Page[]): string {
  const [slug] = makeSlugsUnique([COMMENTS_PAGE_SLUG], pages.map((page) => page.slug))
  return slug
}

/** The parts of a comment's address, like ["current", "settings", "password_set"]. A sub-page takes two. */
export function partsOfTarget(target: CommentTarget): string[] {
  return [...target.page.split('/'), target.group, target.picture].filter((part) => part !== null)
}

export function addressOfTarget(target: CommentTarget): string {
  return partsOfTarget(target).join('/')
}

export function kindOfTarget(target: CommentTarget): TargetKind {
  if (target.picture !== null) return 'picture'
  if (target.group !== null) return 'group'
  return 'page'
}

/** The id an agent answers with: the comment's id and how many times it has changed, like "k3x9m2@3". */
export function commentToken(comment: StoredComment): string {
  return `${comment.id}@${comment.revision}`
}

export function parseCommentToken(token: string): { id: string; revision: number } | null {
  const match = TOKEN_PATTERN.exec(token.trim())
  return match ? { id: match[1], revision: Number(match[2]) } : null
}

export function isCopyFileName(name: string): boolean {
  return COPY_NAME_PATTERN.test(name)
}

/** A target as the page sends it, checked: a page, maybe a group, maybe a picture, each a plain address part. */
export function parseCommentTarget(value: unknown): CommentTarget {
  if (!isCommentTarget(value)) throw new CommentError('refused', 'Say which picture, group or page the comment is on.')
  return { page: value.page, group: value.group, picture: value.picture }
}

/** A spot as the page sends it, checked and kept on the picture. */
export function parseCommentSpot(value: unknown): CommentSpot {
  if (!isCommentSpot(value)) throw new CommentError('refused', 'Say which spot on the picture the comment is about.')
  return { across: clamp(value.across, 0, 1), down: Math.max(0, value.down) }
}

function parseStoredComment(text: string, idFromFileName: string): StoredComment | null {
  try {
    const value = JSON.parse(text)
    return isStoredComment(value) && value.id === idFromFileName ? value : null
  } catch {
    return null
  }
}

function isStoredComment(value: unknown): value is StoredComment {
  const comment = value as StoredComment | null
  return (
    typeof comment?.id === 'string' &&
    ID_PATTERN.test(comment.id) &&
    isCommentTarget(comment.target) &&
    (comment.spot === null || isCommentSpot(comment.spot)) &&
    (comment.sizeThen === null || isImageSize(comment.sizeThen)) &&
    (comment.copyName === null || (typeof comment.copyName === 'string' && isCopyFileName(comment.copyName))) &&
    Array.isArray(comment.messages) &&
    comment.messages.length > 0 &&
    comment.messages.every(isCommentMessage) &&
    typeof comment.isDone === 'boolean' &&
    Number.isInteger(comment.revision) &&
    isFiniteNumber(comment.createdAt) &&
    (comment.agentRead === null || isAgentRead(comment.agentRead))
  )
}

function isAgentRead(value: unknown): value is AgentRead {
  const agentRead = value as AgentRead | null
  return isFiniteNumber(agentRead?.at) && Number.isInteger(agentRead.revision)
}

function isCommentTarget(value: unknown): value is CommentTarget {
  const target = value as CommentTarget | null
  return (
    isPageAddress(target?.page) &&
    (target.group === null || isAddressPart(target.group)) &&
    (target.picture === null || isAddressPart(target.picture))
  )
}

function isCommentSpot(value: unknown): value is CommentSpot {
  const spot = value as CommentSpot | null
  return isFiniteNumber(spot?.across) && isFiniteNumber(spot.down)
}

function isImageSize(value: unknown): value is ImageSize {
  const size = value as ImageSize | null
  return isFiniteNumber(size?.width) && isFiniteNumber(size.height)
}

function isCommentMessage(value: unknown): value is CommentMessage {
  const message = value as CommentMessage | null
  return (
    typeof message?.id === 'string' &&
    (message.from === 'you' || message.from === 'agent') &&
    typeof message.text === 'string' &&
    isFiniteNumber(message.at) &&
    (message.editedAt === null || isFiniteNumber(message.editedAt)) &&
    typeof message.isReadyForReview === 'boolean'
  )
}

function createMessage(from: CommentMessage['from'], text: string, isReadyForReview: boolean): CommentMessage {
  return { id: randomId(), from, text, at: Date.now(), editedAt: null, isReadyForReview }
}

function changed(comment: StoredComment): StoredComment {
  return { ...comment, revision: comment.revision + 1 }
}

function checkYouCanChangeMessage(comment: StoredComment, messageId: string): void {
  const message = comment.messages.find((candidate) => candidate.id === messageId)
  if (!message) throw new CommentError('not-found', 'That message isn’t there any more.')
  const isUnanswered = changeableMessageIdsOf(comment).includes(messageId)
  if (!isUnanswered) throw new CommentError('refused', 'The agent has answered that message, so it stays as it is.')
}

function checkAgentCanAnswer(comment: StoredComment, revisionTheAgentRead: number): void {
  if (comment.isDone) {
    throw new CommentError('refused', `The user marked ${comment.id} done, so there’s nothing to answer.`, comment)
  }
  if (comment.revision !== revisionTheAgentRead) {
    throw new CommentError('stale', `${comment.id} changed since you read it, so your answer wasn’t saved.`, comment)
  }
}

function checkMessageText(text: unknown): string {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (trimmed === '') throw new CommentError('refused', 'Write something first.')
  if (trimmed.length > MESSAGE_LENGTH_LIMIT) throw new CommentError('refused', 'That’s too long for a comment.')
  return trimmed
}

function startsWithParts(parts: string[], prefix: string[]): boolean {
  return prefix.length <= parts.length && prefix.every((part, index) => parts[index] === part)
}

// A moved comment keeps its kind: a picture comment still names a picture, a group comment a group. Its kind and
// how many parts its new address has tell whether that address starts with a sub-page, which takes two parts. A
// sub-page has no loose pictures, so page/group/picture is never a sub-page's loose picture.
function movedTarget(target: CommentTarget, fromParts: string[], toParts: string[]): CommentTarget | null {
  const parts = [...toParts, ...partsOfTarget(target).slice(fromParts.length)]
  const kind = kindOfTarget(target)
  if (!parts.every(isAddressPart)) return null
  const subPage = parts.slice(0, 2).join('/')
  if (kind === 'page' && parts.length === 1) return { page: parts[0], group: null, picture: null }
  if (kind === 'page' && parts.length === 2) return { page: subPage, group: null, picture: null }
  if (kind === 'group' && parts.length === 2) return { page: parts[0], group: parts[1], picture: null }
  if (kind === 'group' && parts.length === 3) return { page: subPage, group: parts[2], picture: null }
  if (kind === 'picture' && parts.length === 2) return { page: parts[0], group: null, picture: parts[1] }
  if (kind === 'picture' && parts.length === 3) return { page: parts[0], group: parts[1], picture: parts[2] }
  if (kind === 'picture' && parts.length === 4) return { page: subPage, group: parts[2], picture: parts[3] }
  return null
}

function cantMoveError(target: CommentTarget, toParts: string[]): CommentError {
  const addressRules: Record<TargetKind, string> = {
    picture:
      'a picture’s address is page/group/picture, page/picture for one loose on its page, or ' +
      'page/sub-page/group/picture on a sub-page',
    group: 'a group’s address is page/group, or page/sub-page/group on a sub-page',
    page: 'a page’s address is just its name, and a sub-page’s is page/sub-page',
  }
  const addressRule = addressRules[kindOfTarget(target)]
  const whatCantMove = `the comment on ${addressOfTarget(target)} can’t go to ${toParts.join('/')}`
  return new CommentError('refused', `Nothing moved: ${whatCantMove}, as ${addressRule}.`)
}

// [page, group, picture, spot, created]. A page's own comments come before its groups, a group's before its
// pictures, and loose pictures after the groups.
function wallPositionOf(comment: StoredComment, pages: Page[]): number[] {
  const found = findTargetInPages(comment.target, pages)
  if (!found) return [Infinity, 0, 0, 0, comment.createdAt]
  const { page, group, picture } = found
  const pageIndex = pages.indexOf(page)
  const looseGroupIndex = picture ? page.groups.length : -1
  const groupIndex = group ? page.groups.indexOf(group) : looseGroupIndex
  const pictureIndex = picture ? (group ? group.pictures : page.loosePictures).indexOf(picture) : -1
  return [pageIndex, groupIndex, pictureIndex, comment.spot?.down ?? 0, comment.createdAt]
}

function compareWallPositions(a: number[], b: number[]): number {
  const firstDifference = a.findIndex((value, index) => value !== b[index])
  if (firstDifference === -1) return 0
  return a[firstDifference] < b[firstDifference] ? -1 : 1
}

// A page's own name, or a sub-page's: its page's name and its own, like "references/opal".
function isPageAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const parts = value.split('/')
  return parts.length <= 2 && parts.every(isAddressPart)
}

function isAddressPart(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value !== '' &&
    value.length <= ADDRESS_PART_LENGTH_LIMIT &&
    !value.startsWith('.') &&
    !/[\\/\0]/.test(value)
  )
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function randomId(): string {
  return [...randomBytes(ID_LENGTH)].map((byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join('')
}

function randomSuffix(): string {
  return randomBytes(4).toString('hex')
}

function ignoreFolderExists(error: NodeJS.ErrnoException): false {
  if (error.code === 'EEXIST') return false
  throw error
}

function ignoreMissingComment(error: unknown): null {
  if (error instanceof CommentError && error.reason === 'not-found') return null
  throw error
}
