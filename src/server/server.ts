import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import http from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { readBuiltPage, screenwallVersion } from './codeVersion.ts'
import type { BuiltPage } from './codeVersion.ts'
import {
  CommentError,
  commentsPageSlugFor,
  createCommentStore,
  findTargetInPages,
  parseCommentSpot,
  parseCommentTarget,
  prepareCommentsForPage,
} from './comments.ts'
import type { CommentStore, ShownComment, StoredComment } from './comments.ts'
import { watchOpenTabs } from './openTabs.ts'
import type { TabWaits } from './openTabs.ts'
import { pickFolderWithMacPicker } from './pickFolder.ts'
import {
  appFolderFor,
  copyPathPrefixFor,
  displayPath,
  findPicturesFolder,
  isFolder,
  projectNameFor,
} from './projects.ts'
import { isInsideFolder, isNoteFileName, isPictureFileName, readPicturesFolder } from './readFolder.ts'
import type { Page } from './readFolder.ts'
import { createSettingsStore, defaultSettingsFilePath } from './settings.ts'
import type { RecentProject } from './settings.ts'
import { VERSION_HEADER, VERSION_META_NAME } from './versionTags.ts'
import { watchCommentsFolder, watchProjectFolder } from './watch.ts'
import type { FolderWatcher } from './watch.ts'

// Screenwall's server, built on Node's own modules only. It hands out the page, project data, and pictures and notes
// from opened pictures folders, keeps the comments you write, and tells open pages when pictures or comments change.
// The page is the one built when it started, so it always fits this server. Started by the command, it stops by
// itself once no tab has it open, or when a Screenwall on newer code asks it to make way.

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
  comments: ShownComment[]
  unreadableCommentFiles: string[]
  commentsPageSlug: string
  commentsHidden: boolean
  foldedPages: string[]
}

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

type LiveProject = {
  clients: Set<ServerResponse>
  watcher: FolderWatcher
  lastSeenContent: string | null
  changeCount: number
  refreshQueue: Promise<void>
  stopTimer?: NodeJS.Timeout
}

export const LOOPBACK_ADDRESS = '127.0.0.1'
const ROUTE_PREFIX = '/_screenwall/'
const API_PREFIX = '/_screenwall/api/'
const FILES_PREFIX = '/_screenwall/files/'
const COPIES_PREFIX = '/_screenwall/copies/'
const ASSETS_PREFIX = '/_screenwall/assets/'
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])
const TAB_ID_PATTERN = /^[a-z0-9-]{8,64}$/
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
  const liveProjects = new Map<string, LiveProject>()
  const openTabs = options.onNoTabOpen ? watchOpenTabs(options.onNoTabOpen, options.tabWaits) : null
  const pageAsBuilt = readBuiltPage(options.pageFolder)
  const version = screenwallVersion(pageAsBuilt)
  const page = pageAsBuilt && { html: htmlNamingVersion(pageAsBuilt.html, version), assets: pageAsBuilt.assets }
  const pageEtag = `"${version}"`
  let openFolderPicker: Promise<string | null> | null = null

  return {
    handleRequest(request, response, next) {
      routeRequest(request, response, next).catch((error) => answerWithError(request, response, error))
    },
    openFolder,
    version,
    close() {
      stopAllLiveProjects()
      openTabs?.stopWatching()
    },
  }

  async function routeRequest(request: IncomingMessage, response: ServerResponse, next?: () => void): Promise<void> {
    response.setHeader(VERSION_HEADER, version)
    if (!isAddressedToThisComputer(request)) throw new RequestError(403, 'Screenwall only answers requests to localhost.')
    if (hasDotSegments(request.url ?? '/')) throw new RequestError(400, 'Addresses can’t contain “.” or “..”.')
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (url.pathname.startsWith(API_PREFIX)) return answerApiRequest(request, response, url)
    if (url.pathname.startsWith(FILES_PREFIX)) return serveProjectFile(request, response, url)
    if (url.pathname.startsWith(COPIES_PREFIX)) return serveCommentCopy(request, response, url)
    if (next) return next()
    if (url.pathname.startsWith(ASSETS_PREFIX)) return servePageAsset(request, response, url)
    return servePage(request, response, url)
  }

  async function answerApiRequest(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const method = request.method ?? 'GET'
    const changesSomething = method !== 'GET' && method !== 'HEAD'
    if (changesSomething) checkRequestComesFromThisComputer(request)
    const [route, slug, action, ...rest] = url.pathname.slice(API_PREFIX.length).split('/').map(decodePathSegment)

    if (route === 'hello' && method === 'GET') return sendJson(response, { app: 'screenwall', version })
    if (route === 'stop' && method === 'POST') return stopToMakeWay(response)
    if (route === 'start' && method === 'GET') return sendJson(response, await readStartScreenData())
    if (route === 'open' && method === 'POST') return sendJson(response, await openFolderFromRequest(request))
    if (route === 'pick-folder' && method === 'POST') return sendJson(response, await pickAndOpenFolder())
    if (route === 'tabs' && action === undefined) return answerTabRequest(response, slug, method)
    if (route === 'recent' && slug && method === 'DELETE') {
      settings.removeProject(slug)
      return sendNoContent(response)
    }
    if (route === 'projects' && slug) return answerProjectRequest(request, response, slug, [action, ...rest], method)
    throw new RequestError(404, 'Not found.')
  }

  // The command asks this when it finds this Screenwall running other code. It stops once the answer is out, which
  // frees the port for the command's own, and its tabs reconnect to that one.
  function stopToMakeWay(response: ServerResponse): void {
    const onStopAsked = options.onStopAsked
    if (!onStopAsked) throw new RequestError(404, 'Not found.')
    response.on('finish', onStopAsked)
    sendNoContent(response)
  }

  // POST tabs          a tab is on its way: the command sends this as it opens one
  // PUT tabs/<id>      this tab is open: each tab sends this every half minute, also from the background
  // DELETE tabs/<id>   this tab is closing
  function answerTabRequest(response: ServerResponse, tabId: string | null | undefined, method: string): void {
    if (tabId === undefined && method === 'POST') openTabs?.expectTab()
    else if (tabId === undefined) throw new RequestError(404, 'Not found.')
    else if (tabId === null || !TAB_ID_PATTERN.test(tabId)) throw new RequestError(400, 'That isn’t a tab’s id.')
    else if (method === 'PUT') openTabs?.tabCheckedIn(tabId)
    else if (method === 'DELETE') openTabs?.tabClosed(tabId)
    else throw new RequestError(404, 'Not found.')
    sendNoContent(response)
  }

  async function answerProjectRequest(
    request: IncomingMessage,
    response: ServerResponse,
    slug: string,
    [action, ...rest]: (string | null | undefined)[],
    method: string,
  ): Promise<void> {
    const project = settings.findProject(slug)
    if (!project) throw new RequestError(404, `Screenwall doesn’t know a project called “${slug}”.`)

    if (action === undefined && method === 'GET') return sendJson(response, await readProjectData(project))
    if (action === 'events' && method === 'GET') return streamProjectChanges(request, response, project)
    if (action === 'comments') return answerCommentsRequest(request, response, project, rest, method)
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

  // POST comments                              start a comment
  // POST comments/clear-done                   delete done comments and the copies no comment uses
  // DELETE comments/<id>                       delete a whole comment, replies and all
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
    const store = commentStoreFor(project)
    const [commentId = '', part = '', messageId = ''] = parts.map((segment) => segment ?? '')
    const isAboutAllComments = parts.length === 0
    const isAboutDoneComments = parts.length === 1 && commentId === 'clear-done'
    const isAboutOneComment = parts.length === 1 && !isAboutDoneComments
    const isAboutMessages = parts.length === 2 && part === 'messages'
    const isAboutOneMessage = parts.length === 3 && part === 'messages'
    const isAboutBeingDone = parts.length === 2 && part === 'done'

    if (isAboutAllComments && method === 'POST') {
      const comment = await startCommentFromRequest(request, project, store)
      return answerCommentChange(response, project, { id: comment.id })
    }
    if (isAboutDoneComments && method === 'POST') {
      const clearedCount = await store.clearDoneComments()
      return answerCommentChange(response, project, { clearedCount })
    }
    if (isAboutOneComment && method === 'DELETE') {
      await store.deleteComment(commentId)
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
      return answerCommentChange(response, project)
    }
    if (isAboutBeingDone && method === 'PUT') {
      const body = await readJsonBody(request)
      await store.setDone(commentId, body.isDone === true)
      return answerCommentChange(response, project)
    }
    throw new RequestError(404, 'Not found.')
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
    const isSizeKnown = picture !== null && picture.width !== null && picture.height !== null
    return store.startComment({
      target,
      spot: picture ? parseCommentSpot(body.spot) : null,
      sizeThen: isSizeKnown ? { width: picture.width as number, height: picture.height as number } : null,
      pictureFile: picture ? path.join(picturesFolder, ...picture.path.split('/')) : null,
      text: textFrom(body),
    })
  }

  // Tells open pages straight away rather than waiting for the folder watcher, then answers.
  function answerCommentChange(response: ServerResponse, project: RecentProject, answer?: object): void {
    const live = liveProjects.get(project.slug)
    if (live) queueRefresh(project.slug, live, { tellPages: true })
    if (answer) sendJson(response, answer)
    else sendNoContent(response)
  }

  function commentStoreFor(project: RecentProject): CommentStore {
    return createCommentStore(appFolderFor(project.folder))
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
    const { comments, unreadableFiles } = await commentStoreFor(project).readComments()
    return {
      slug: project.slug,
      name: project.name,
      folder: displayPath(project.folder),
      folderExists,
      copyPathPrefix: copyPathPrefixFor(project.folder, picturesFolder),
      pictureSize: project.pictureSize,
      guidePath: displayPath(options.guideFile),
      pages,
      comments: prepareCommentsForPage(comments, pages),
      unreadableCommentFiles: unreadableFiles,
      commentsPageSlug: commentsPageSlugFor(pages),
      commentsHidden: project.commentsHidden,
      foldedPages: project.foldedPages,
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
      lastSeenContent: null,
      changeCount: 0,
      refreshQueue: Promise.resolve(),
    }
    liveProjects.set(project.slug, live)
    queueRefresh(project.slug, live, { tellPages: false })
    const refreshAndTellPages = () => queueRefresh(project.slug, live, { tellPages: true })
    const picturesWatcher = watchProjectFolder(project.folder, refreshAndTellPages)
    const commentsWatcher = watchCommentsFolder(commentStoreFor(project).commentsFolder, refreshAndTellPages)
    live.watcher = {
      close() {
        picturesWatcher.close()
        commentsWatcher.close()
      },
    }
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
    const contentNow = JSON.stringify([data.folderExists, data.pages, data.comments, data.unreadableCommentFiles])
    const contentChanged = contentNow !== live.lastSeenContent
    live.lastSeenContent = contentNow
    if (!contentChanged || !tellPages) return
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

  // Copies of pictures are named after their content, so a browser can keep them for good.
  async function serveCommentCopy(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    checkMethodReadsOnly(request)
    const [projectSegment = '', copyName = '', ...moreSegments] = url.pathname.slice(COPIES_PREFIX.length).split('/')
    const project = settings.findProject(decodePathSegment(projectSegment) ?? '')
    const isOneFileName = moreSegments.length === 0
    const copyFile = project && isOneFileName ? await commentStoreFor(project).resolveCopyFile(copyName) : null
    if (!copyFile) throw new RequestError(404, 'Not found.')
    await sendFile(request, response, copyFile, 'public, max-age=31536000, immutable')
  }

  // Assets are only ever the ones read as Screenwall started, so nothing outside them can be asked for.
  function servePageAsset(request: IncomingMessage, response: ServerResponse, url: URL): void {
    checkMethodReadsOnly(request)
    const builtPage = pageOrNotBuilt()
    const fileNames = decodeFileNames(url.pathname.slice(ASSETS_PREFIX.length).split('/'))
    const assetName = fileNames?.join('/') ?? ''
    const asset = builtPage.assets.get(assetName)
    if (!asset) throw new RequestError(404, 'Not found.')
    const file = { name: assetName, content: asset }
    sendFileFromMemory(request, response, file, 'public, max-age=31536000, immutable', pageEtag)
  }

  function servePage(request: IncomingMessage, response: ServerResponse, url: URL): void {
    checkMethodReadsOnly(request)
    if (url.pathname.startsWith(ROUTE_PREFIX)) throw new RequestError(404, 'Not found.')
    const builtPage = pageOrNotBuilt()
    sendFileFromMemory(request, response, { name: 'index.html', content: builtPage.html }, 'no-cache', pageEtag)
  }

  function pageOrNotBuilt(): BuiltPage {
    if (page) return page
    const howToBuild = `Run "npm run build" in ${REPO_FOLDER}, then start Screenwall again.`
    throw new RequestError(503, `Screenwall’s page wasn’t built when it started. ${howToBuild}`)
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

// The page and its assets come from memory, as read when Screenwall started. Their ETag is Screenwall's version, which
// changes whenever they do.
function sendFileFromMemory(
  request: IncomingMessage,
  response: ServerResponse,
  file: { name: string; content: Buffer },
  cacheControl: string,
  etag: string,
): void {
  const headers = { 'Cache-Control': cacheControl, ETag: etag, 'X-Content-Type-Options': 'nosniff' }
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, headers).end()
    return
  }
  const contentType = CONTENT_TYPES[path.extname(file.name).toLowerCase()] ?? 'application/octet-stream'
  response.writeHead(200, { ...headers, 'Content-Type': contentType, 'Content-Length': file.content.length })
  response.end(request.method === 'HEAD' ? undefined : file.content)
}

// The page reads from this which Screenwall handed it out, and reloads once another one answers it.
function htmlNamingVersion(html: Buffer, version: string): Buffer {
  const versionTag = `<meta name="${VERSION_META_NAME}" content="${version}" />`
  return Buffer.from(html.toString('utf8').replace('</head>', `  ${versionTag}\n  </head>`))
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

function textFrom(body: Record<string, unknown>): string {
  return typeof body.text === 'string' ? body.text : ''
}

function withHomeFolderExpanded(folder: string): string {
  const startsAtHome = folder === '~' || folder.startsWith('~/')
  return startsAtHome ? path.join(os.homedir(), folder.slice(1)) : folder
}
