import type { CommentMessage, CommentSpot, CommentTarget, ShownComment } from '../server/comments.ts'
import type { ProjectData } from '../server/projectData.ts'
import type { Group, Page, Picture } from '../server/readFolder.ts'
import type { RecentProjectSummary, StartScreenData } from '../server/startScreen.ts'
import { VERSION_HEADER, VERSION_META_NAME } from '../server/versionTags.ts'

// Talking to Screenwall's server. Its routes all start with /_screenwall/, so no project name clashes with them.
// Once another Screenwall answers, one that replaced the Screenwall that handed out this page, the page reloads.

export type { Group, Page, Picture, ProjectData, RecentProjectSummary, StartScreenData }
export type { CommentMessage, CommentSpot, CommentTarget, ShownComment }

/** A comment as the page sends it: what it's on, the spot when that's a picture, and the first message. */
export type NewCommentRequest = { target: CommentTarget; spot: CommentSpot | null; text: string }

/** A request the server answered with an error, with the message it gave. */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const API = '/_screenwall/api'

export function loadStartScreen(): Promise<StartScreenData> {
  return requestJson(`${API}/start`)
}

export function loadProject(slug: string): Promise<ProjectData> {
  return requestJson(projectAddress(slug))
}

export function openFolder(folder: string): Promise<{ slug: string }> {
  return requestJson(`${API}/open`, { method: 'POST', body: { folder } })
}

export function pickFolder(): Promise<{ slug: string } | { cancelled: true }> {
  return requestJson(`${API}/pick-folder`, { method: 'POST', body: {} })
}

export function removeRecentProject(slug: string): Promise<void> {
  return requestJson(`${API}/recent/${encodeURIComponent(slug)}`, { method: 'DELETE' })
}

/** Kept alive past a page reload, so a size set just before reloading isn't lost. */
export function savePictureSize(slug: string, size: number): Promise<void> {
  return requestJson(`${projectAddress(slug)}/size`, { method: 'PUT', body: { size }, keepalive: true })
}

export function recordProjectOpened(slug: string): Promise<void> {
  return requestJson(`${projectAddress(slug)}/opened`, { method: 'POST', body: {} })
}

export function startComment(projectSlug: string, newComment: NewCommentRequest): Promise<{ id: string }> {
  return requestJson(commentsAddress(projectSlug), { method: 'POST', body: newComment })
}

export function addCommentMessage(projectSlug: string, commentId: string, text: string): Promise<void> {
  return requestJson(`${commentsAddress(projectSlug, commentId)}/messages`, { method: 'POST', body: { text } })
}

export function editCommentMessage(
  projectSlug: string,
  commentId: string,
  messageId: string,
  text: string,
): Promise<void> {
  const address = `${commentsAddress(projectSlug, commentId)}/messages/${encodeURIComponent(messageId)}`
  return requestJson(address, { method: 'PUT', body: { text } })
}

export function deleteCommentMessage(projectSlug: string, commentId: string, messageId: string): Promise<void> {
  const address = `${commentsAddress(projectSlug, commentId)}/messages/${encodeURIComponent(messageId)}`
  return requestJson(address, { method: 'DELETE' })
}

/** Deletes a whole comment, replies and all. */
export function deleteComment(projectSlug: string, commentId: string): Promise<void> {
  return requestJson(commentsAddress(projectSlug, commentId), { method: 'DELETE' })
}

/** Brings back a comment deleted in the last minute, as it was. */
export function restoreDeletedComment(projectSlug: string, commentId: string): Promise<void> {
  return requestJson(`${commentsAddress(projectSlug, commentId)}/restore`, { method: 'POST', body: {} })
}

export function setCommentDone(projectSlug: string, commentId: string, isDone: boolean): Promise<void> {
  return requestJson(`${commentsAddress(projectSlug, commentId)}/done`, { method: 'PUT', body: { isDone } })
}

export function clearDoneComments(projectSlug: string): Promise<{ clearedCount: number }> {
  return requestJson(`${commentsAddress(projectSlug)}/clear-done`, { method: 'POST', body: {} })
}

export function saveCommentsHidden(projectSlug: string, hidden: boolean): Promise<void> {
  const address = `${projectAddress(projectSlug)}/comments-hidden`
  return requestJson(address, { method: 'PUT', body: { hidden } })
}

export function saveFoldedPage(projectSlug: string, pageSlug: string, folded: boolean): Promise<void> {
  const address = `${projectAddress(projectSlug)}/folded-pages`
  return requestJson(address, { method: 'PUT', body: { page: pageSlug, folded } })
}

/** The copy of a picture a comment keeps. It's named after its content, so it never changes. */
export function commentCopyAddress(projectSlug: string, copyName: string): string {
  return `/_screenwall/copies/${encodeURIComponent(projectSlug)}/${encodeURIComponent(copyName)}`
}

/** Tells Screenwall this tab still has it open, so it keeps running. */
export function tellScreenwallTabIsOpen(tabId: string): Promise<void> {
  return requestJson(`${API}/tabs/${encodeURIComponent(tabId)}`, { method: 'PUT' })
}

/** Tells Screenwall this tab is closing. Kept alive past the page, which is going away as it's sent. */
export function tellScreenwallTabClosed(tabId: string): Promise<void> {
  return requestJson(`${API}/tabs/${encodeURIComponent(tabId)}`, { method: 'DELETE', keepalive: true })
}

export function projectChangesAddress(slug: string): string {
  return `${projectAddress(slug)}/events`
}

/** The picture's file address. The version changes with the file, so the browser never shows an old copy. */
export function pictureFileAddress(projectSlug: string, picture: Picture): string {
  const encodedPath = picture.path.split('/').map(encodeURIComponent).join('/')
  return `/_screenwall/files/${encodeURIComponent(projectSlug)}/${encodedPath}?v=${picture.version}`
}

function projectAddress(slug: string): string {
  return `${API}/projects/${encodeURIComponent(slug)}`
}

function commentsAddress(projectSlug: string, commentId?: string): string {
  const address = `${projectAddress(projectSlug)}/comments`
  return commentId === undefined ? address : `${address}/${encodeURIComponent(commentId)}`
}

type RequestOptions = { method?: string; body?: unknown; keepalive?: boolean }

async function requestJson<T>(address: string, { method = 'GET', body, keepalive = false }: RequestOptions = {}): Promise<T> {
  const response = await fetch(address, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive,
  })
  if (isAnsweredByAnotherScreenwall(response)) return reloadFromTheAnsweringScreenwall()
  if (response.status === 204) return undefined as T
  const answer = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, answer.error ?? `Screenwall answered ${response.status}.`)
  return answer as T
}

// The page names the version of the Screenwall that handed it out. In development it names none, so it never reloads.
function isAnsweredByAnotherScreenwall(response: Response): boolean {
  const answeringVersion = response.headers.get(VERSION_HEADER)
  const pageVersion = document.querySelector<HTMLMetaElement>(`meta[name="${VERSION_META_NAME}"]`)?.content
  return pageVersion !== undefined && answeringVersion !== null && answeringVersion !== pageVersion
}

// The answer is left unread, since it may not fit this page, which is going away.
function reloadFromTheAnsweringScreenwall(): Promise<never> {
  window.location.reload()
  return new Promise(() => {})
}
