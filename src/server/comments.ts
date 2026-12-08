import { randomBytes } from 'node:crypto'
import type { ImageSize } from './imageSize.ts'
import { makeSlugsUnique } from './names.ts'
import type { Group, Page, Picture } from './readFolder.ts'

// Comments for agents: what a comment is, whose turn it is, what you and an agent may change, and where on the wall it
// is. Nothing here touches the disk: commentStore.ts keeps each comment in a file, and both the server and the
// `screenwall comments` command change comments through it. The design is in docs/spec.md, under Comments.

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

/** Where a comment's picture, group or page is on the wall now. */
export type FoundTarget = { page: Page; group: Group | null; picture: Picture | null }

/** What a new comment starts with, checked, with its copy of the picture kept: `text` is its first message. */
export type CommentStart = {
  id: string
  target: CommentTarget
  spot: CommentSpot | null
  sizeThen: ImageSize | null
  copyName: string | null
  text: string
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

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ID_LENGTH = 6
const ID_PATTERN = /^[a-z0-9]{6}$/
const TOKEN_PATTERN = /^([a-z0-9]{6})@(\d+)$/
const COPY_NAME_PATTERN = /^[0-9a-f]{16}\.(png|jpg|jpeg|webp|gif)$/
const MESSAGE_LENGTH_LIMIT = 20_000
const ADDRESS_PART_LENGTH_LIMIT = 500
const COMMENTS_PAGE_SLUG = 'comments'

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

/** A new id for a comment or a message: six letters and digits. */
export function randomId(): string {
  return [...randomBytes(ID_LENGTH)].map((byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join('')
}

/** True for a comment's id as `randomId` makes it, which names the comment's file without climbing out of a folder. */
export function isCommentId(id: string): boolean {
  return ID_PATTERN.test(id)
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

/** A message as you or an agent wrote it, trimmed. Refused when it's empty or too long. */
export function checkMessageText(text: unknown): string {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (trimmed === '') throw new CommentError('refused', 'Write something first.')
  if (trimmed.length > MESSAGE_LENGTH_LIMIT) throw new CommentError('refused', 'That’s too long for a comment.')
  return trimmed
}

/** A comment file's text, checked: null unless it holds a whole comment, the one its file is named after. */
export function parseStoredComment(text: string, idFromFileName: string): StoredComment | null {
  try {
    const value = JSON.parse(text)
    return isStoredComment(value) && value.id === idFromFileName ? value : null
  } catch {
    return null
  }
}

/** A new comment with your first message, so it's the agent's turn. */
export function createComment(start: CommentStart): StoredComment {
  const firstMessage = createMessage('you', start.text, false)
  return {
    id: start.id,
    target: start.target,
    spot: start.spot,
    sizeThen: start.sizeThen,
    copyName: start.copyName,
    messages: [firstMessage],
    isDone: false,
    revision: 1,
    createdAt: firstMessage.at,
    agentRead: null,
  }
}

/** The comment with a new message from you, which opens it again if it was done. */
export function withMessageFromYou(comment: StoredComment, text: string): StoredComment {
  const message = createMessage('you', text, false)
  return changed({ ...comment, messages: [...comment.messages, message], isDone: false })
}

/** The comment with one of your messages changed. Refused once the agent has answered it. */
export function withMessageFromYouEdited(comment: StoredComment, messageId: string, text: string): StoredComment {
  checkYouCanChangeMessage(comment, messageId)
  const editMessage = (message: CommentMessage) =>
    message.id === messageId ? { ...message, text, editedAt: Date.now() } : message
  return changed({ ...comment, messages: comment.messages.map(editMessage) })
}

/** The comment without one of your messages, or null when it was the only one. Refused once the agent answered it. */
export function withoutMessageFromYou(comment: StoredComment, messageId: string): StoredComment | null {
  checkYouCanChangeMessage(comment, messageId)
  const messagesLeft = comment.messages.filter((message) => message.id !== messageId)
  return messagesLeft.length === 0 ? null : changed({ ...comment, messages: messagesLeft })
}

/** The comment marked done, or open again. The same comment when it already is, so nothing changes. */
export function withDone(comment: StoredComment, isDone: boolean): StoredComment {
  const isAlreadySo = comment.isDone === isDone
  return isAlreadySo ? comment : changed({ ...comment, isDone })
}

/** The comment with the agent's answer. Refused when it's done, or changed since the agent read it. */
export function withAnswerFromAgent(
  comment: StoredComment,
  revisionTheAgentRead: number,
  text: string,
  isReadyForReview: boolean,
): StoredComment {
  checkAgentCanAnswer(comment, revisionTheAgentRead)
  const answer = createMessage('agent', text, isReadyForReview)
  return changed({ ...comment, messages: [...comment.messages, answer] })
}

/** True for a comment on the address [parts], or on something inside it. */
export function isOnOrInside(target: CommentTarget, parts: string[]): boolean {
  return startsWithParts(partsOfTarget(target), parts)
}

// A moved comment keeps its kind: a picture comment still names a picture, a group comment a group. Its kind and
// how many parts its new address has tell whether that address starts with a sub-page, which takes two parts. A
// sub-page has no loose pictures, so page/group/picture is never a sub-page's loose picture.
export function movedTarget(target: CommentTarget, fromParts: string[], toParts: string[]): CommentTarget | null {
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

export function cantMoveError(target: CommentTarget, toParts: string[]): CommentError {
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

function isStoredComment(value: unknown): value is StoredComment {
  const comment = value as StoredComment | null
  return (
    typeof comment?.id === 'string' &&
    isCommentId(comment.id) &&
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

function startsWithParts(parts: string[], prefix: string[]): boolean {
  return prefix.length <= parts.length && prefix.every((part, index) => parts[index] === part)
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
