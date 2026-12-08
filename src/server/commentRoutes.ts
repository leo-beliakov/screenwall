import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { findTargetInPages, parseCommentSpot, parseCommentTarget } from './comments.ts'
import type { StoredComment } from './comments.ts'
import { createCommentStore, KEEP_DELETED_MS } from './commentStore.ts'
import type { CommentStore } from './commentStore.ts'
import type { LiveProjects } from './liveProjects.ts'
import { appFolderFor, findPicturesFolder } from './projects.ts'
import { readPicturesFolder } from './readFolder.ts'
import type { Page } from './readFolder.ts'
import { readJsonBody, RequestError, sendJson, sendNoContent } from './requests.ts'
import type { RecentProject } from './settings.ts'

// What the page sends as you write, answer, resolve and delete a project's comments. The rules are in comments.ts.

/** Answers the page's requests about a project's comments, and tells its open pages about each change. */
export type CommentRoutes = {
  answerCommentsRequest(
    request: IncomingMessage,
    response: ServerResponse,
    project: RecentProject,
    parts: (string | null | undefined)[],
    method: string,
  ): Promise<void>
}

export function createCommentRoutes(liveProjects: LiveProjects): CommentRoutes {
  return { answerCommentsRequest }

  // POST comments                              start a comment
  // POST comments/clear-done                   delete done comments and the copies no comment uses
  // DELETE comments/<id>                       delete a whole comment, replies and all
  // POST comments/<id>/restore                 bring back a comment deleted in the last minute
  // POST comments/<id>/messages                add a message, which opens a done comment again
  // PUT, DELETE comments/<id>/messages/<id>    change or delete a message the agent hasn't answered
  // PUT comments/<id>/done                     mark done, or open again
  async function answerCommentsRequest(
    request: IncomingMessage,
    response: ServerResponse,
    project: RecentProject,
    parts: (string | null | undefined)[],
    method: string,
  ): Promise<void> {
    const store = createCommentStore(appFolderFor(project.folder))
    const [commentId = '', part = '', messageId = ''] = parts.map((segment) => segment ?? '')
    const isAboutAllComments = parts.length === 0
    const isAboutDoneComments = parts.length === 1 && commentId === 'clear-done'
    const isAboutOneComment = parts.length === 1 && !isAboutDoneComments
    const isAboutMessages = parts.length === 2 && part === 'messages'
    const isAboutOneMessage = parts.length === 3 && part === 'messages'
    const isAboutBeingDone = parts.length === 2 && part === 'done'
    const isAboutRestoring = parts.length === 2 && part === 'restore'

    if (isAboutAllComments && method === 'POST') {
      const comment = await startCommentFromRequest(request, project, store)
      return answerCommentChange(response, project, { id: comment.id })
    }
    if (isAboutDoneComments && method === 'POST') {
      const clearedCount = await store.clearDoneComments()
      removeDeletedCommentsLater(store)
      return answerCommentChange(response, project, { clearedCount })
    }
    if (isAboutOneComment && method === 'DELETE') {
      await store.deleteComment(commentId)
      removeDeletedCommentsLater(store)
      return answerCommentChange(response, project)
    }
    if (isAboutRestoring && method === 'POST') {
      await store.restoreComment(commentId)
      return answerCommentChange(response, project)
    }
    if (isAboutMessages && method === 'POST') {
      await store.addMessageFromYou(commentId, textFrom(await readJsonBody(request)))
      return answerCommentChange(response, project)
    }
    if (isAboutOneMessage && method === 'PUT') {
      await store.editMessageFromYou(commentId, messageId, textFrom(await readJsonBody(request)))
      return answerCommentChange(response, project)
    }
    if (isAboutOneMessage && method === 'DELETE') {
      await store.deleteMessageFromYou(commentId, messageId)
      removeDeletedCommentsLater(store)
      return answerCommentChange(response, project)
    }
    if (isAboutBeingDone && method === 'PUT') {
      const body = await readJsonBody(request)
      await store.setDone(commentId, body.isDone === true)
      return answerCommentChange(response, project)
    }
    throw new RequestError(404, 'Not found.')
  }

  // Tells open pages straight away rather than waiting for the folder watcher, then answers.
  function answerCommentChange(response: ServerResponse, project: RecentProject, answer?: object): void {
    liveProjects.tellOpenPagesNow(project.slug)
    if (answer) sendJson(response, answer)
    else sendNoContent(response)
  }
}

// A deleted comment can be brought back for a minute, and then goes for good: here, or at the next deletion if
// Screenwall stopped before then.
function removeDeletedCommentsLater(store: CommentStore): void {
  const removeThem = () => store.removeOldDeletedComments().catch(() => {})
  setTimeout(removeThem, KEEP_DELETED_MS + 1_000).unref()
}

// A comment can only be started on what's on the wall now. A comment on a picture keeps a copy of it.
async function startCommentFromRequest(
  request: IncomingMessage,
  project: RecentProject,
  store: CommentStore,
): Promise<StoredComment> {
  const body = await readJsonBody(request)
  const target = parseCommentTarget(body.target)
  const picturesFolder = await findPicturesFolder(project.folder)
  const pages = await readPicturesFolder(picturesFolder).catch((): Page[] => [])
  const found = findTargetInPages(target, pages)
  if (!found) throw new RequestError(404, 'That isn’t on the wall any more.')
  const picture = found.picture
  return store.startComment({
    target,
    spot: picture ? parseCommentSpot(body.spot) : null,
    sizeThen: picture?.size ?? null,
    pictureFile: picture ? path.join(picturesFolder, ...picture.path.split('/')) : null,
    text: textFrom(body),
  })
}

function textFrom(body: Record<string, unknown>): string {
  return typeof body.text === 'string' ? body.text : ''
}
