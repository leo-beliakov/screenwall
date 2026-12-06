import path from 'node:path'
import { formatTimeAgo } from '../web/time.ts'
import {
  APP_FOLDER_NAME,
  CommentError,
  commentStatusOf,
  commentToken,
  createCommentStore,
  findTargetInPages,
  kindOfTarget,
  partsOfTarget,
  sortCommentsInWallOrder,
} from './comments.ts'
import type { CommentMessage, CommentSpot, CommentStore, FoundTarget, StoredComment } from './comments.ts'
import type { ImageSize } from './imageSize.ts'
import { labelFromName, slugFromName } from './names.ts'
import { displayPath, findPicturesFolder, isFolder, PICTURES_FOLDER_NAME } from './projects.ts'
import { isPictureFileName, readPicturesFolder } from './readFolder.ts'
import type { Page } from './readFolder.ts'

// `screenwall comments`: how agents read and answer the comments left in Screenwall. It works on the comment files
// directly, whether or not Screenwall is running.

/** Where the command runs, and where it prints its answers and its refusals. */
export type CommandContext = { workingFolder: string; print(text: string): void; printError(text: string): void }

/** What the command works on: the app's comments and what's on its wall now. */
type Wall = { store: CommentStore; pages: Page[]; picturesFolder: string; workingFolder: string; now: number }

/** A page, group or picture an agent was pointed at, maybe down to one comment. */
type Address = { parts: string[]; commentId: string | null }

export const COMMENTS_USAGE = `Comments left in Screenwall for agents. Run this in the app's folder.

  screenwall comments                    list the comments waiting on you
  screenwall comments <address>          only those on a page, group or picture, like current/settings
  screenwall comments ready <id> <text>  say what you changed, once you've drawn the picture again and seen
                                         the fix: marks the comment ready for review
  screenwall comments reply <id> <text>  answer with a question, or with why you can't
  screenwall comments move <address> <new address>
                                         move the comments on a picture, group or page you renamed

Give ids as the list prints them, like k3x9m2@3. If a comment changed since you listed it, your answer is refused
and the comment is shown as it is now.`

const NO_PROJECT_HERE = 'There’s no Screenwall project here. Run this in the folder that has the screenwall folder.'
const THIRD = 1 / 3

/** Runs `screenwall comments …` and resolves with the exit code. */
export async function runCommentsCommand(commandArguments: string[], context: CommandContext): Promise<number> {
  const [subcommand, ...rest] = commandArguments
  const wantsHelp = subcommand === '--help' || subcommand === '-h'
  if (wantsHelp) {
    context.print(COMMENTS_USAGE)
    return 0
  }
  const wall = await readWall(context.workingFolder)
  if (!wall) {
    context.printError(NO_PROJECT_HERE)
    return 1
  }
  try {
    if (subcommand === 'ready') return await answerComment(wall, rest, true, context)
    if (subcommand === 'reply') return await answerComment(wall, rest, false, context)
    if (subcommand === 'move') return await moveComments(wall, rest, context)
    const isListing = rest.length === 0 && !subcommand?.startsWith('-')
    if (!isListing) return refuseWithUsage(context)
    return await listCommentsWaitingOnAgents(wall, subcommand ?? null, context)
  } catch (error) {
    if (!(error instanceof CommentError)) throw error
    context.printError(error.message)
    return 1
  }
}

async function readWall(workingFolder: string): Promise<Wall | null> {
  const appFolder = await findAppFolder(workingFolder)
  if (appFolder === null) return null
  const picturesFolder = await findPicturesFolder(appFolder)
  const pages = await readPicturesFolder(picturesFolder).catch((): Page[] => [])
  return { store: createCommentStore(appFolder), pages, picturesFolder, workingFolder, now: Date.now() }
}

// The folder a project is named after, as the server finds it: from where the command runs upwards, the first folder
// that has comments, is a `screenwall` folder (so its parent), or has a `screenwall` folder.
async function findAppFolder(workingFolder: string): Promise<string | null> {
  for (let folder = workingFolder; ; folder = path.dirname(folder)) {
    if (await isFolder(path.join(folder, APP_FOLDER_NAME))) return folder
    if (path.basename(folder).toLowerCase() === PICTURES_FOLDER_NAME) return path.dirname(folder)
    if (await isFolder(path.join(folder, PICTURES_FOLDER_NAME))) return folder
    const isTopFolder = path.dirname(folder) === folder
    if (isTopFolder) return null
  }
}

async function listCommentsWaitingOnAgents(
  wall: Wall,
  addressText: string | null,
  context: CommandContext,
): Promise<number> {
  const { comments, unreadableFiles } = await wall.store.readComments()
  const address = addressText === null ? null : parseAddressToList(addressText)
  const commentsInPart = address ? comments.filter((comment) => isAtAddress(comment, address)) : comments
  const waitingComments = commentsInPart.filter((comment) => commentStatusOf(comment) === 'waiting-on-agent')
  const commentsInWallOrder = sortCommentsInWallOrder(waitingComments, wall.pages)

  for (const comment of commentsInWallOrder) context.print(`${describeCommentForAgent(comment, wall)}\n`)
  if (unreadableFiles.length > 0) context.print(describeUnreadableFiles(unreadableFiles, wall))
  context.print(describeWhatWaits(commentsInWallOrder.length, address))
  await wall.store.recordAgentRead(commentsInWallOrder)
  return 0
}

// A stale answer is refused, and the agent is shown the comment as it is now, which counts as reading it.
async function answerComment(
  wall: Wall,
  [token, ...words]: string[],
  isReadyForReview: boolean,
  context: CommandContext,
): Promise<number> {
  if (!token) return refuseWithUsage(context)
  try {
    const answered = await wall.store.answerAsAgent(token, words.join(' '), isReadyForReview)
    const whatHappened = isReadyForReview ? 'Marked it ready for review' : 'Answered'
    context.print(`${whatHappened}. ${commentToken(answered)} now waits on the user.`)
    return 0
  } catch (error) {
    const isStale = error instanceof CommentError && error.reason === 'stale' && error.comment !== null
    if (!isStale) throw error
    const commentNow = error.comment as StoredComment
    context.printError(`${error.message} Here it is now:\n`)
    context.printError(`${describeCommentForAgent(commentNow, wall)}\n`)
    context.printError(`Answer it again with its new id, ${commentToken(commentNow)}.`)
    await wall.store.recordAgentRead([commentNow])
    return 1
  }
}

async function moveComments(
  wall: Wall,
  [fromText, toText, ...extra]: string[],
  context: CommandContext,
): Promise<number> {
  if (!fromText || !toText || extra.length > 0) return refuseWithUsage(context)
  const fromParts = parseAddress(fromText).parts
  const toParts = parseAddress(toText).parts
  const isEitherAddressEmpty = fromParts.length === 0 || toParts.length === 0
  if (isEitherAddressEmpty) throw new CommentError('refused', 'Say which page, group or picture to move from and to.')
  const from = fromParts.join('/')
  const to = toParts.join('/')
  const moved = await wall.store.moveComments(fromParts, toParts)
  if (moved.length === 0) {
    context.print(`No comments are on ${from}.`)
    return 0
  }
  context.print(`Moved ${countOf(moved.length, 'comment')} from ${from} to ${to}.`)
  const notOnWall = moved.filter((comment) => findTargetInPages(comment.target, wall.pages) === null)
  const missingAddresses = new Set(notOnWall.map((comment) => partsOfTarget(comment.target).join('/')))
  if (missingAddresses.size > 0) {
    context.print(`Not on the wall yet, so its comments show once it's drawn: ${[...missingAddresses].join(', ')}`)
  }
  return 0
}

function describeCommentForAgent(comment: StoredComment, wall: Wall): string {
  const found = findTargetInPages(comment.target, wall.pages)
  const kind = kindOfTarget(comment.target)
  const whereItIsNow = found
    ? pathForAgent(fullPathOf(found, wall), wall)
    : `not on the wall, so it was renamed or removed. If you renamed it, move its comments.`
  const lines = [`${commentToken(comment)}  on the ${kind} ${labelsOf(comment, found, wall)}`, `Now:  ${whereItIsNow}`]
  if (comment.copyName) lines.push(`Then: ${pathForAgent(wall.store.copyFilePath(comment.copyName), wall)}`)
  if (comment.spot) lines.push(`Spot: ${describeSpot(comment.spot, comment.sizeThen)}`)
  for (const message of comment.messages) lines.push(...describeMessage(message, comment, wall.now))
  return lines.join('\n')
}

// A sub-page's labels start with its page's, like "References › Opal › Setup".
function labelsOf(comment: StoredComment, found: FoundTarget | null, wall: Wall): string {
  const parentPage = found ? wall.pages.find((page) => page.slug === found.page.parentSlug) : undefined
  const labels = found
    ? [parentPage?.label, found.page.label, found.group?.label, found.picture?.label]
    : partsOfTarget(comment.target).map(labelFromName)
  return labels.filter((label) => label !== undefined).join(' › ')
}

function fullPathOf({ page, group, picture }: FoundTarget, wall: Wall): string {
  if (picture) return path.join(wall.picturesFolder, ...picture.path.split('/'))
  const parentPage = wall.pages.find((candidate) => candidate.slug === page.parentSlug)
  const pageFolder = path.join(wall.picturesFolder, parentPage?.folderName ?? '', page.folderName ?? '')
  return `${group ? path.join(pageFolder, group.folderName) : pageFolder}${path.sep}`
}

// Paths from where the agent runs the command, so it can open them as they are.
function pathForAgent(fullPath: string, wall: Wall): string {
  const relativePath = path.relative(wall.workingFolder, fullPath)
  const isInsideWorkingFolder = relativePath !== '' && !relativePath.startsWith('..') && !path.isAbsolute(relativePath)
  const trailingSlash = fullPath.endsWith(path.sep) ? '/' : ''
  return isInsideWorkingFolder ? `${relativePath.split(path.sep).join('/')}${trailingSlash}` : displayPath(fullPath)
}

// The spot in pixels of the picture as it was, which is what the copy shows, and in words.
function describeSpot(spot: CommentSpot, sizeThen: ImageSize | null): string {
  if (!sizeThen) return `${Math.round(spot.across * 100)}% across, ${spot.down.toFixed(2)} picture widths down`
  const x = Math.round(spot.across * sizeThen.width)
  const y = Math.round(spot.down * sizeThen.width)
  const inWords = spotInWords(spot.across, y / sizeThen.height)
  return `x ${x}, y ${y} in the picture then (${sizeThen.width} × ${sizeThen.height}), ${inWords}`
}

function spotInWords(acrossShare: number, downShare: number): string {
  const across = acrossShare < THIRD ? 'left' : acrossShare > 2 * THIRD ? 'right' : 'middle'
  const down = downShare < THIRD ? 'top' : downShare > 2 * THIRD ? 'bottom' : 'middle'
  const isInTheMiddle = across === 'middle' && down === 'middle'
  return isInTheMiddle ? 'in the middle' : `${down} ${across}`
}

// Messages are signed User and Agent. Once an agent has read a comment, what the user added or changed since is
// marked, so an agent coming back sees what's new.
function describeMessage(message: CommentMessage, comment: StoredComment, now: number): string[] {
  const author = message.from === 'you' ? 'User' : 'Agent'
  const readAt = comment.agentRead?.at ?? Infinity
  const isNew = message.from === 'you' && message.at > readAt
  const isChanged = message.from === 'you' && !isNew && (message.editedAt ?? 0) > readAt
  const notes = [
    formatTimeAgo(message.at, now),
    message.isReadyForReview ? 'ready for review' : null,
    isNew ? 'new' : null,
    isChanged ? 'changed' : null,
  ]
  const heading = `${author}, ${notes.filter((note) => note !== null).join(', ')}:`
  const indentedText = message.text.split('\n').map((line) => `  ${line}`)
  return [heading, ...indentedText]
}

function describeUnreadableFiles(fileNames: string[], wall: Wall): string {
  const paths = fileNames.map((fileName) => pathForAgent(path.join(wall.store.commentsFolder, fileName), wall))
  return `Screenwall can’t read ${countOf(fileNames.length, 'comment file')}: ${paths.join(', ')}\n`
}

function describeWhatWaits(waitingCount: number, address: Address | null): string {
  const where = address ? ` on ${address.parts.join('/') || 'that page'}` : ''
  if (waitingCount === 0) return `No comments${where} wait on you.`
  const verb = waitingCount === 1 ? 'waits' : 'wait'
  return [
    `${countOf(waitingCount, 'comment')}${where} ${verb} on you. Answer each one with its id:`,
    '  screenwall comments ready <id> "<what you changed>"   once you’ve drawn the picture again and seen the fix',
    '  screenwall comments reply <id> "<a question, or why you can’t>"',
    'List the comments again before you finish, for ones that came in meanwhile.',
  ].join('\n')
}

// Agents get addresses in many forms: `current/settings`, a picture's path like
// `screenwall/1_current/3_settings/2_password_set.png`, or a Screenwall address with `?comment=` from the browser.
function parseAddress(text: string): Address {
  try {
    if (/^https?:\/\//.test(text)) return parseScreenwallAddress(text)
    const names = text.split(/[\\/]/).filter((name) => name !== '' && name !== '.')
    const namesInPicturesFolder = names.slice(names.lastIndexOf(PICTURES_FOLDER_NAME) + 1)
    return { parts: namesInPicturesFolder.map(addressPartFromName), commentId: null }
  } catch {
    throw new CommentError('refused', `“${text}” isn’t an address Screenwall knows.`)
  }
}

// An address of the whole wall, like the pictures folder's own path, lists everything.
function parseAddressToList(text: string): Address | null {
  const address = parseAddress(text)
  const isWholeWall = address.parts.length === 0 && address.commentId === null
  return isWholeWall ? null : address
}

function parseScreenwallAddress(text: string): Address {
  const url = new URL(text)
  const [, ...parts] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  return { parts, commentId: url.searchParams.get('comment') }
}

function addressPartFromName(name: string): string {
  const withoutExtension = isPictureFileName(name) ? name.slice(0, -path.extname(name).length) : name
  return slugFromName(withoutExtension)
}

function isAtAddress(comment: StoredComment, address: Address): boolean {
  const targetParts = partsOfTarget(comment.target)
  const isInPart = address.parts.every((part, index) => targetParts[index] === part)
  const isTheComment = address.commentId === null || address.commentId === comment.id
  return isInPart && isTheComment
}

function refuseWithUsage(context: CommandContext): number {
  context.printError(COMMENTS_USAGE)
  return 1
}

function countOf(count: number, thing: string): string {
  return `${count} ${thing}${count === 1 ? '' : 's'}`
}
