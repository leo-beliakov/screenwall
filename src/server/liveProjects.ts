import type { IncomingMessage, ServerResponse } from 'node:http'
import { createCommentStore } from './commentStore.ts'
import { readProjectData } from './projectData.ts'
import { appFolderFor } from './projects.ts'
import type { RecentProject, SettingsStore } from './settings.ts'
import { watchCommentsFolder, watchProjectFolder } from './watch.ts'
import type { FolderWatcher } from './watch.ts'

// An open page listens to its project here (Server-Sent Events) and refetches the project whenever it hears
// "changed". Screenwall watches a project's pictures and comments while a page listens, and a little longer.

/** The projects open pages listen to, each watched for changes to what its pages show. */
export type LiveProjects = {
  streamProjectChanges(request: IncomingMessage, response: ServerResponse, project: RecentProject): void
  /** Tells the project's open pages straight away, rather than waiting for the folder watcher. */
  tellOpenPagesNow(slug: string): void
  stopAll(): void
}

type LiveProject = {
  clients: Set<ServerResponse>
  watcher: FolderWatcher
  lastSeenContent: string | null
  changeCount: number
  refreshQueue: Promise<void>
  stopTimer?: NodeJS.Timeout
}

const HEARTBEAT_MS = 25_000
const STOP_WATCHING_DELAY_MS = 10_000

export function createLiveProjects(settings: SettingsStore, guideFile: string): LiveProjects {
  const liveProjects = new Map<string, LiveProject>()

  return { streamProjectChanges, tellOpenPagesNow, stopAll: stopAllLiveProjects }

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

  function tellOpenPagesNow(slug: string): void {
    const live = liveProjects.get(slug)
    if (live) queueRefresh(slug, live, { tellPages: true })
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
    const commentsFolder = createCommentStore(appFolderFor(project.folder)).commentsFolder
    const picturesWatcher = watchProjectFolder(project.folder, refreshAndTellPages)
    const commentsWatcher = watchCommentsFolder(commentsFolder, refreshAndTellPages)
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
    const data = await readProjectData(project, guideFile)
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
}
