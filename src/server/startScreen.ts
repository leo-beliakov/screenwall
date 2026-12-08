import { realpath } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pickFolderWithMacPicker } from './pickFolder.ts'
import { displayPath, isFolder, projectNameFor } from './projects.ts'
import { readJsonBody, RequestError } from './requests.ts'
import type { RecentProject, SettingsStore } from './settings.ts'

// The start screen: the recent projects, and opening a folder by its path or with the Mac's folder picker.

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

/** Reads what the start screen shows, and opens folders as projects, which adds them to the recent ones. */
export type StartScreenRoutes = {
  readStartScreenData(): Promise<StartScreenData>
  openFolder(folder: string): Promise<RecentProject>
  openFolderFromRequest(request: IncomingMessage): Promise<{ slug: string }>
  pickAndOpenFolder(): Promise<{ slug: string } | { cancelled: true }>
}

export function createStartScreenRoutes(settings: SettingsStore): StartScreenRoutes {
  let openFolderPicker: Promise<string | null> | null = null

  return { readStartScreenData, openFolder, openFolderFromRequest, pickAndOpenFolder }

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
}

function withHomeFolderExpanded(folder: string): string {
  const startsAtHome = folder === '~' || folder.startsWith('~/')
  return startsAtHome ? path.join(os.homedir(), folder.slice(1)) : folder
}
