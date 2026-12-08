import http from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { createBuiltPageRoutes } from './builtPage.ts'
import { createCommentRoutes } from './commentRoutes.ts'
import { CommentError } from './comments.ts'
import { createLiveProjects } from './liveProjects.ts'
import { watchOpenTabs } from './openTabs.ts'
import type { TabWaits } from './openTabs.ts'
import { createProjectFileRoutes } from './projectFiles.ts'
import { createProjectRoutes } from './projectRoutes.ts'
import {
  API_PREFIX,
  ASSETS_PREFIX,
  checkRequestComesFromThisComputer,
  COPIES_PREFIX,
  decodePathSegment,
  FILES_PREFIX,
  hasDotSegments,
  isAddressedToThisComputer,
  RequestError,
  sendJson,
  sendNoContent,
} from './requests.ts'
import { createSettingsStore, defaultSettingsFilePath } from './settings.ts'
import type { RecentProject } from './settings.ts'
import { createStartScreenRoutes } from './startScreen.ts'
import { answerTabRequest, stopToMakeWay } from './stopRoutes.ts'
import { VERSION_HEADER } from './versionTags.ts'

// Screenwall's server, built on Node's own modules only. It hands out the page, project data, and pictures and notes
// from opened pictures folders, keeps the comments you write, and tells open pages when pictures or comments change.
// The page is the one built when it started, so it always fits this server. Started by the command, it stops by
// itself once no tab has it open, or when a Screenwall on newer code asks it to make way. This file sends each request
// to the part that answers it.

/** Where Screenwall keeps its settings, its built page (null in development) and the folder guide. */
export type ScreenwallOptions = {
  settingsFile: string
  pageFolder: string | null
  guideFile: string
  /** Called once no tab has had Screenwall open for a little while. Without it, Screenwall runs until it's closed. */
  onNoTabOpen?: () => void
  /** Called, after answering, when a Screenwall on newer code asks this one to make way. Without it, it refuses. */
  onStopAsked?: () => void
  tabWaits?: TabWaits
}

/** Answers requests. `next` passes on anything that isn't Screenwall's, as in development with Vite. */
export type Screenwall = {
  handleRequest(request: IncomingMessage, response: ServerResponse, next?: () => void): void
  openFolder(folder: string): Promise<RecentProject>
  /** The fingerprint of the code it runs and the page it hands out. */
  version: string
  close(): void
}

/** A Screenwall listening on this computer only. */
export type RunningScreenwall = { server: Server; screenwall: Screenwall; port: number; close(): void }

export const LOOPBACK_ADDRESS = '127.0.0.1'
const REPO_FOLDER = path.resolve(import.meta.dirname, '..', '..')

export function defaultScreenwallOptions(): ScreenwallOptions {
  return {
    settingsFile: defaultSettingsFilePath(),
    pageFolder: path.join(REPO_FOLDER, 'dist'),
    guideFile: path.join(REPO_FOLDER, 'docs', 'guide.md'),
  }
}

/** Starts Screenwall on 127.0.0.1 only. Rejects with EADDRINUSE if the port is taken. */
export async function startScreenwallServer(options: ScreenwallOptions, port: number): Promise<RunningScreenwall> {
  const screenwall = createScreenwall(options)
  const server = http.createServer((request, response) => screenwall.handleRequest(request, response))
  // A Screenwall that couldn't listen must not wait for tabs, or it would stop the process once it gave up on them.
  await listenOnLoopback(server, port).catch((error) => {
    screenwall.close()
    throw error
  })
  const close = () => {
    screenwall.close()
    server.close()
    server.closeAllConnections()
  }
  return { server, screenwall, port: (server.address() as AddressInfo).port, close }
}

export function createScreenwall(options: ScreenwallOptions): Screenwall {
  const settings = createSettingsStore(options.settingsFile)
  const openTabs = options.onNoTabOpen ? watchOpenTabs(options.onNoTabOpen, options.tabWaits) : null
  const builtPage = createBuiltPageRoutes(options.pageFolder)
  const startScreen = createStartScreenRoutes(settings)
  const projectFiles = createProjectFileRoutes(settings)
  const liveProjects = createLiveProjects(settings, options.guideFile)
  const commentRoutes = createCommentRoutes(liveProjects)
  const projectRoutes = createProjectRoutes(settings, options.guideFile, liveProjects, commentRoutes)
  const version = builtPage.version

  return {
    handleRequest(request, response, next) {
      routeRequest(request, response, next).catch((error) => answerWithError(request, response, error))
    },
    openFolder: startScreen.openFolder,
    version,
    close() {
      liveProjects.stopAll()
      openTabs?.stopWatching()
    },
  }

  async function routeRequest(request: IncomingMessage, response: ServerResponse, next?: () => void): Promise<void> {
    response.setHeader(VERSION_HEADER, version)
    if (!isAddressedToThisComputer(request)) throw new RequestError(403, 'Screenwall only answers requests to localhost.')
    if (hasDotSegments(request.url ?? '/')) throw new RequestError(400, 'Addresses can’t contain “.” or “..”.')
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (url.pathname.startsWith(API_PREFIX)) return answerApiRequest(request, response, url)
    if (url.pathname.startsWith(FILES_PREFIX)) return projectFiles.serveProjectFile(request, response, url)
    if (url.pathname.startsWith(COPIES_PREFIX)) return projectFiles.serveCommentCopy(request, response, url)
    if (next) return next()
    if (url.pathname.startsWith(ASSETS_PREFIX)) return builtPage.servePageAsset(request, response, url)
    return builtPage.servePage(request, response, url)
  }

  async function answerApiRequest(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const method = request.method ?? 'GET'
    const changesSomething = method !== 'GET' && method !== 'HEAD'
    if (changesSomething) checkRequestComesFromThisComputer(request)
    const [route, slug, action, ...rest] = url.pathname.slice(API_PREFIX.length).split('/').map(decodePathSegment)

    if (route === 'hello' && method === 'GET') return sendJson(response, { app: 'screenwall', version })
    if (route === 'stop' && method === 'POST') return stopToMakeWay(response, options.onStopAsked)
    if (route === 'start' && method === 'GET') return sendJson(response, await startScreen.readStartScreenData())
    if (route === 'open' && method === 'POST') {
      return sendJson(response, await startScreen.openFolderFromRequest(request))
    }
    if (route === 'pick-folder' && method === 'POST') return sendJson(response, await startScreen.pickAndOpenFolder())
    if (route === 'tabs' && action === undefined) return answerTabRequest(response, openTabs, slug, method)
    if (route === 'recent' && slug && method === 'DELETE') {
      settings.removeProject(slug)
      return sendNoContent(response)
    }
    if (route === 'projects' && slug) {
      return projectRoutes.answerProjectRequest(request, response, slug, [action, ...rest], method)
    }
    throw new RequestError(404, 'Not found.')
  }
}

function listenOnLoopback(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, LOOPBACK_ADDRESS, () => {
      server.off('error', reject)
      resolve()
    })
  })
}

function answerWithError(request: IncomingMessage, response: ServerResponse, error: unknown): void {
  const knownError = error instanceof CommentError ? requestErrorFrom(error) : error
  const status = knownError instanceof RequestError ? knownError.status : 500
  const message = knownError instanceof RequestError ? knownError.message : 'Something went wrong in Screenwall.'
  if (status === 500) console.error(error)
  if (response.headersSent) {
    response.destroy()
    return
  }
  const isApiRequest = (request.url ?? '').startsWith(API_PREFIX)
  const contentType = isApiRequest ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8'
  const body = isApiRequest ? JSON.stringify({ error: message }) : message
  response.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store' }).end(body)
}

function requestErrorFrom(error: CommentError): RequestError {
  const statuses = { 'not-found': 404, refused: 400, stale: 409 }
  return new RequestError(statuses[error.reason], error.message)
}
