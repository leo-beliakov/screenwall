import type { IncomingMessage, ServerResponse } from 'node:http'
import type { CommentRoutes } from './commentRoutes.ts'
import type { LiveProjects } from './liveProjects.ts'
import { readProjectData } from './projectData.ts'
import { readJsonBody, RequestError, sendJson, sendNoContent } from './requests.ts'
import type { SettingsStore } from './settings.ts'

// The routes under /_screenwall/api/projects/<slug>: what the project's page shows, its live updates, its comments,
// and the settings Screenwall keeps for it.

/** Answers the requests about one recent project, by its address part. */
export type ProjectRoutes = {
  answerProjectRequest(
    request: IncomingMessage,
    response: ServerResponse,
    slug: string,
    parts: (string | null | undefined)[],
    method: string,
  ): Promise<void>
}

export function createProjectRoutes(
  settings: SettingsStore,
  guideFile: string,
  liveProjects: LiveProjects,
  commentRoutes: CommentRoutes,
): ProjectRoutes {
  return { answerProjectRequest }

  async function answerProjectRequest(
    request: IncomingMessage,
    response: ServerResponse,
    slug: string,
    [action, ...rest]: (string | null | undefined)[],
    method: string,
  ): Promise<void> {
    const project = settings.findProject(slug)
    if (!project) throw new RequestError(404, `Screenwall doesn’t know a project called “${slug}”.`)

    if (action === undefined && method === 'GET') return sendJson(response, await readProjectData(project, guideFile))
    if (action === 'events' && method === 'GET') return liveProjects.streamProjectChanges(request, response, project)
    if (action === 'comments') return commentRoutes.answerCommentsRequest(request, response, project, rest, method)
    if (action === 'size' && method === 'PUT') {
      const body = await readJsonBody(request)
      settings.setPictureSize(slug, Number(body.size))
      return sendNoContent(response)
    }
    if (action === 'comments-hidden' && method === 'PUT') {
      const body = await readJsonBody(request)
      settings.setCommentsHidden(slug, body.hidden === true)
      return sendNoContent(response)
    }
    if (action === 'folded-pages' && method === 'PUT') {
      const body = await readJsonBody(request)
      if (typeof body.page !== 'string') throw new RequestError(400, 'Say which page to fold.')
      settings.setPageFolded(slug, body.page, body.folded === true)
      return sendNoContent(response)
    }
    if (action === 'opened' && method === 'POST') {
      settings.recordProjectOpened(project.folder, project.name)
      return sendNoContent(response)
    }
    throw new RequestError(404, 'Not found.')
  }
}
