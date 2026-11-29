import { createReadStream, existsSync } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import http from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { pickFolderWithMacPicker } from './pickFolder.ts'
import { copyPathPrefixFor, displayPath, findPicturesFolder, isFolder, projectNameFor } from './projects.ts'
import { isInsideFolder, isNoteFileName, isPictureFileName, readPicturesFolder } from './readFolder.ts'
import type { Page } from './readFolder.ts'
import { createSettingsStore, defaultSettingsFilePath } from './settings.ts'
import type { RecentProject } from './settings.ts'
import { watchProjectFolder } from './watch.ts'
import type { FolderWatcher } from './watch.ts'

// Screenwall's server, built on Node's own modules only. It hands out the page, project data, and pictures and notes
// from opened pictures folders, and tells open pages when pictures change.

/** What the start screen shows. */
export type StartScreenData = { recentProjects: RecentProjectSummary[]; canPickFolder: boolean }

/** One line of the recent projects list. */
export type RecentProjectSummary = {
  slug: string
  name: string
  folder: string
  lastOpened: number
  folderExists: boolean
}

/** Everything a project's page shows. */
export type ProjectData = {
  slug: string
  name: string
  folder: string
  folderExists: boolean
  copyPathPrefix: string
  pictureSize: number
  guidePath: string
  pages: Page[]
}

/** Where Screenwall keeps its settings, its built page (null in development) and the folder guide. */
export type ScreenwallOptions = { settingsFile: string; pageFolder: string | null; guideFile: string }

/** Answers requests. `next` passes on anything that isn't Screenwall's, as in development with Vite. */
export type Screenwall = {
  handleRequest(request: IncomingMessage, response: ServerResponse, next?: () => void): void
  openFolder(folder: string): Promise<RecentProject>
  close(): void
}

/** A Screenwall listening on this computer only. */
export type RunningScreenwall = { server: Server; screenwall: Screenwall; port: number; close(): void }

type LiveProject = {
  clients: Set<ServerResponse>
  watcher: FolderWatcher
  lastSeenPages: string | null
  changeCount: number
  refreshQueue: Promise<void>
  stopTimer?: NodeJS.Timeout
}

export const LOOPBACK_ADDRESS = '127.0.0.1'
const ROUTE_PREFIX = '/_screenwall/'
const API_PREFIX = '/_screenwall/api/'
const FILES_PREFIX = '/_screenwall/files/'
const ASSETS_PREFIX = '/_screenwall/assets/'
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])
const BODY_SIZE_LIMIT = 64 * 1024
const HEARTBEAT_MS = 25_000
const STOP_WATCHING_DELAY_MS = 10_000
const REPO_FOLDER = path.resolve(import.meta.dirname, '..', '..')
const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
}

class RequestError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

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
  await listenOnLoopback(server, port)
  const close = () => {
    screenwall.close()
    server.close()
    server.closeAllConnections()
  }
  return { server, screenwall, port: (server.address() as AddressInfo).port, close }
}

export function createScreenwall(options: ScreenwallOptions): Screenwall {
  const settings = createSettingsStore(options.settingsFile)
  const liveProjects = new Map<string, LiveProject>()
  let openFolderPicker: Promise<string | null> | null = null

  return {
    handleRequest(request, response, next) {
      routeRequest(request, response, next).catch((error) => answerWithError(request, response, error))
    },
    openFolder,
    close: stopAllLiveProjects,
  }

  async function routeRequest(request: IncomingMessage, response: ServerResponse, next?: () => void): Promise<void> {
    if (!isAddressedToThisComputer(request)) throw new RequestError(403, 'Screenwall only answers requests to localhost.')
    if (hasDotSegments(request.url ?? '/')) throw new RequestError(400, 'Addresses can’t contain “.” or “..”.')
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (url.pathname.startsWith(API_PREFIX)) return answerApiRequest(request, response, url)
    if (url.pathname.startsWith(FILES_PREFIX)) return serveProjectFile(request, response, url)
    if (next) return next()
    if (url.pathname.startsWith(ASSETS_PREFIX)) return servePageAsset(request, response, url)
    return servePage(request, response, url)
  }

  async function answerApiRequest(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const method = request.method ?? 'GET'
    const changesSomething = method !== 'GET' && method !== 'HEAD'
    if (changesSomething) checkRequestComesFromThisComputer(request)
    const [route, slug, action] = url.pathname.slice(API_PREFIX.length).split('/').map(decodePathSegment)

    if (route === 'hello' && method === 'GET') return sendJson(response, { app: 'screenwall' })
    if (route === 'start' && method === 'GET') return sendJson(response, await readStartScreenData())
    if (route === 'open' && method === 'POST') return sendJson(response, await openFolderFromRequest(request))
    if (route === 'pick-folder' && method === 'POST') return sendJson(response, await pickAndOpenFolder())
    if (route === 'recent' && slug && method === 'DELETE') {
      settings.removeProject(slug)
      return sendNoContent(response)
    }
    if (route === 'projects' && slug) return answerProjectRequest(request, response, slug, action, method)
    throw new RequestError(404, 'Not found.')
  }

  async function answerProjectRequest(
    request: IncomingMessage,
    response: ServerResponse,
    slug: string,
    action: string | null | undefined,
    method: string,
  ): Promise<void> {
    const project = settings.findProject(slug)
    if (!project) throw new RequestError(404, `Screenwall doesn’t know a project called “${slug}”.`)

    if (action === undefined && method === 'GET') return sendJson(response, await readProjectData(project))
    if (action === 'events' && method === 'GET') return streamProjectChanges(request, response, project)
    if (action === 'size' && method === 'PUT') {
      const body = await readJsonBody(request)
      settings.setPictureSize(slug, Number(body.size))
      return sendNoContent(response)
    }
    if (action === 'opened' && method === 'POST') {
      settings.recordProjectOpened(project.folder, project.name)
      return sendNoContent(response)
    }
    throw new RequestError(404, 'Not found.')
  }

  async function openFolder(folder: string): Promise<RecentProject> {
    const fullPath = path.resolve(withHomeFolderExpanded(folder))
    if (!(await isFolder(fullPath))) throw new RequestError(400, `There’s no folder at ${displayPath(fullPath)}.`)
    const realFolder = await realpath(fullPath)
    return settings.recordProjectOpened(realFolder, projectNameFor(realFolder))
  }

  async function openFolderFromRequest(request: IncomingMessage): Promise<{ slug: string }> {
    const body = await readJsonBody(request)
    const folder = typeof body.folder === 'string' ? withHomeFolderExpanded(body.folder.trim()) : ''
    if (!path.isAbsolute(folder)) throw new RequestError(400, 'Type the full path of a folder, like ~/Projects/my-app.')
    const project = await openFolder(folder)
    return { slug: project.slug }
  }

  async function pickAndOpenFolder(): Promise<{ slug: string } | { cancelled: true }> {
    if (process.platform !== 'darwin') throw new RequestError(404, 'The folder picker only works on a Mac.')
    openFolderPicker ??= pickFolderWithMacPicker().finally(() => {
      openFolderPicker = null
    })
    const folder = await openFolderPicker
    if (folder === null) return { cancelled: true }
    const project = await openFolder(folder)
    return { slug: project.slug }
  }

  async function readStartScreenData(): Promise<StartScreenData> {
    const projects = settings.listRecentProjects()
    const recentProjects = await Promise.all(
      projects.map(async (project) => ({
        slug: project.slug,
        name: project.name,
        folder: displayPath(project.folder),
        lastOpened: project.lastOpened,
        folderExists: await isFolder(project.folder),
      })),
    )
    return { recentProjects, canPickFolder: process.platform === 'darwin' }
  }

  async function readProjectData(project: RecentProject): Promise<ProjectData> {
    const folderExists = await isFolder(project.folder)
    const picturesFolder = folderExists ? await findPicturesFolder(project.folder) : project.folder
    const pages = folderExists ? await readPicturesFolder(picturesFolder).catch((): Page[] => []) : []
    return {
      slug: project.slug,
      name: project.name,
      folder: displayPath(project.folder),
      folderExists,
      copyPathPrefix: copyPathPrefixFor(project.folder, picturesFolder),
      pictureSize: project.pictureSize,
      guidePath: displayPath(options.guideFile),
      pages,
    }
  }

  // An open page listens here (Server-Sent Events) and refetches the project whenever it hears "changed".
  function streamProjectChanges(request: IncomingMessage, response: ServerResponse, project: RecentProject): void {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    })
    response.write('retry: 1000\n\n')
    const live = liveProjects.get(project.slug) ?? startLiveProject(project)
    clearTimeout(live.stopTimer)
    live.clients.add(response)
    const heartbeat = setInterval(() => response.write(': still here\n\n'), HEARTBEAT_MS)

    request.on('close', () => {
      clearInterval(heartbeat)
      live.clients.delete(response)
      const nobodyIsListening = live.clients.size === 0
      if (nobodyIsListening) live.stopTimer = setTimeout(() => stopLiveProject(project.slug), STOP_WATCHING_DELAY_MS)
    })
  }

  function startLiveProject(project: RecentProject): LiveProject {
    const live: LiveProject = {
      clients: new Set(),
      watcher: { close() {} },
      lastSeenPages: null,
      changeCount: 0,
      refreshQueue: Promise.resolve(),
    }
    liveProjects.set(project.slug, live)
    queueRefresh(project.slug, live, { tellPages: false })
    live.watcher = watchProjectFolder(project.folder, () => queueRefresh(project.slug, live, { tellPages: true }))
    return live
  }

  function queueRefresh(slug: string, live: LiveProject, { tellPages }: { tellPages: boolean }): void {
    live.refreshQueue = live.refreshQueue
      .then(() => refreshLiveProject(slug, live, tellPages))
      .catch((error) => console.error(error))
  }

  // A change on disk only reaches the pages if it changes what they show, so a re-render that touches many files
  // without changing them, or files Screenwall ignores, doesn't make pages refetch.
  async function refreshLiveProject(slug: string, live: LiveProject, tellPages: boolean): Promise<void> {
    const project = settings.findProject(slug)
    if (!project) return
    const data = await readProjectData(project)
    const pagesNow = JSON.stringify([data.folderExists, data.pages])
    const pagesChanged = pagesNow !== live.lastSeenPages
    live.lastSeenPages = pagesNow
    if (!pagesChanged || !tellPages) return
    live.changeCount++
    for (const client of live.clients) client.write(`event: changed\ndata: ${live.changeCount}\n\n`)
  }

  function stopLiveProject(slug: string): void {
    liveProjects.get(slug)?.watcher.close()
    liveProjects.delete(slug)
  }

  function stopAllLiveProjects(): void {
    for (const live of liveProjects.values()) {
      clearTimeout(live.stopTimer)
      live.watcher.close()
      live.clients.forEach((client) => client.end())
    }
    liveProjects.clear()
  }

  async function serveProjectFile(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    checkMethodReadsOnly(request)
    const [projectSegment = '', ...fileSegments] = url.pathname.slice(FILES_PREFIX.length).split('/')
    const project = settings.findProject(decodePathSegment(projectSegment) ?? '')
    const fileNames = decodeFileNames(fileSegments)
    if (!project || !fileNames) throw new RequestError(404, 'Not found.')
    const filePath = await resolveFileInsidePicturesFolder(project.folder, fileNames)
    if (!filePath) throw new RequestError(404, 'Not found.')
    await sendFile(request, response, filePath, 'no-cache')
  }

  async function servePageAsset(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    checkMethodReadsOnly(request)
    const pageFolder = builtPageFolder()
    const fileNames = decodeFileNames(url.pathname.slice(ASSETS_PREFIX.length).split('/'))
    if (!fileNames) throw new RequestError(404, 'Not found.')
    // The names can't hold ".." or slashes, so this stays inside the assets folder.
    const assetPath = path.join(pageFolder, 'assets', ...fileNames)
    await sendFile(request, response, assetPath, 'public, max-age=31536000, immutable')
  }

  async function servePage(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    checkMethodReadsOnly(request)
    if (url.pathname.startsWith(ROUTE_PREFIX)) throw new RequestError(404, 'Not found.')
    await sendFile(request, response, path.join(builtPageFolder(), 'index.html'), 'no-cache')
  }

  function builtPageFolder(): string {
    const pageFolder = options.pageFolder
    const isBuilt = pageFolder !== null && existsSync(path.join(pageFolder, 'index.html'))
    if (!isBuilt) throw new RequestError(503, `Screenwall’s page isn’t built yet. Run "npm run build" in ${REPO_FOLDER}.`)
    return pageFolder
  }
}

/** The real path of a picture or note inside a project's pictures folder, after following links; null otherwise. */
export async function resolveFileInsidePicturesFolder(openedFolder: string, fileNames: string[]): Promise<string | null> {
  try {
    const picturesFolder = await findPicturesFolder(openedFolder)
    const realPicturesFolder = await realpath(picturesFolder)
    const realFile = await realpath(path.join(picturesFolder, ...fileNames))
    const realName = path.basename(realFile)
    const isPictureOrNote = isPictureFileName(realName) || isNoteFileName(realName)
    const requestedName = fileNames[fileNames.length - 1]
    const askedForPictureOrNote = isPictureFileName(requestedName) || isNoteFileName(requestedName)
    if (!isInsideFolder(realFile, realPicturesFolder) || !isPictureOrNote || !askedForPictureOrNote) return null
    return (await stat(realFile)).isFile() ? realFile : null
  } catch {
    return null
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

// A web page elsewhere could point its own domain name at 127.0.0.1 to read Screenwall's answers, so Screenwall
// only answers requests addressed to localhost.
function isAddressedToThisComputer(request: IncomingMessage): boolean {
  const host = request.headers.host
  if (!host) return false
  try {
    return LOCAL_HOSTNAMES.has(new URL(`http://${host}`).hostname)
  } catch {
    return false
  }
}

// Changes (opening folders, the folder picker) are only taken from Screenwall's own page or from programs on this
// computer, never from another site's page.
function checkRequestComesFromThisComputer(request: IncomingMessage): void {
  const origin = request.headers.origin
  if (origin === undefined) return
  let hostname = ''
  try {
    hostname = new URL(origin).hostname
  } catch {
    hostname = ''
  }
  if (!LOCAL_HOSTNAMES.has(hostname)) throw new RequestError(403, 'Screenwall only takes changes from its own page.')
}

// Browsers remove "." and ".." from addresses before sending them, so only a tool trying to climb out of a folder
// sends them. They're refused outright rather than cleaned up.
function hasDotSegments(rawUrl: string): boolean {
  const rawPath = rawUrl.split('?')[0]
  return rawPath.split(/[\\/]/).some((segment) => {
    const name = decodePathSegment(segment)
    return name === '.' || name === '..'
  })
}

function checkMethodReadsOnly(request: IncomingMessage): void {
  const method = request.method ?? 'GET'
  if (method !== 'GET' && method !== 'HEAD') throw new RequestError(405, 'Only GET works here.')
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const isJson = (request.headers['content-type'] ?? '').startsWith('application/json')
  if (!isJson) throw new RequestError(415, 'Send JSON.')
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > BODY_SIZE_LIMIT) throw new RequestError(413, 'That’s too much to send.')
  }
  try {
    const parsed = JSON.parse(body)
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    throw new RequestError(400, 'That isn’t JSON.')
  }
}

function decodePathSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

// File names from an address: no empty parts, no dot files or folders (which also rules out "." and ".."), and no
// slashes hidden in encoded form.
function decodeFileNames(segments: string[]): string[] | null {
  const names = segments.map(decodePathSegment)
  const isSafeName = (name: string | null) =>
    name !== null && name !== '' && !name.startsWith('.') && !/[\\/\0]/.test(name)
  if (names.length === 0 || !names.every(isSafeName)) return null
  return names as string[]
}

async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  filePath: string,
  cacheControl: string,
): Promise<void> {
  const stats = await stat(filePath).catch(() => null)
  if (!stats?.isFile()) throw new RequestError(404, 'Not found.')
  const etag = `"${Math.trunc(stats.mtimeMs).toString(36)}-${stats.size.toString(36)}"`
  const headers = { 'Cache-Control': cacheControl, ETag: etag, 'X-Content-Type-Options': 'nosniff' }
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, headers).end()
    return
  }
  const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  response.writeHead(200, { ...headers, 'Content-Type': contentType, 'Content-Length': stats.size })
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  await pipeline(createReadStream(filePath), response).catch(() => response.destroy())
}

function sendJson(response: ServerResponse, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(body)
}

function sendNoContent(response: ServerResponse): void {
  response.writeHead(204, { 'Cache-Control': 'no-store' }).end()
}

function answerWithError(request: IncomingMessage, response: ServerResponse, error: unknown): void {
  const status = error instanceof RequestError ? error.status : 500
  const message = error instanceof RequestError ? error.message : 'Something went wrong in Screenwall.'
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

function withHomeFolderExpanded(folder: string): string {
  const startsAtHome = folder === '~' || folder.startsWith('~/')
  return startsAtHome ? path.join(os.homedir(), folder.slice(1)) : folder
}
